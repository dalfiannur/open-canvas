//! A Kiwi message as its fields' encoded bytes, so that a field nobody changed is written back
//! as it was, whether or not this crate knows what it means.

use open_pencil_fig::kiwi::{Malformed, Reader, Result, Schema};

#[derive(Clone)]
pub(super) struct Fields<'s> {
    schema: &'s Schema,
    definition: usize,
    /// Each field's position in the definition and its encoded value, in the order written.
    entries: Vec<(usize, Vec<u8>)>,
}

impl<'s> Fields<'s> {
    pub(super) fn empty(schema: &'s Schema, definition: usize) -> Self {
        Self {
            schema,
            definition,
            entries: Vec::new(),
        }
    }

    /// Reads the message at the reader's position.
    fn read(
        schema: &'s Schema,
        definition: usize,
        bytes: &[u8],
        reader: &mut Reader<'_>,
    ) -> Result<Self> {
        let mut entries = Vec::new();
        reader.message(schema, definition, |reader, index| {
            let start = reader.position;
            reader.skip_field(schema, &schema.definitions[definition].fields[index])?;
            entries.push((index, bytes[start..reader.position].to_vec()));
            Ok(true)
        })?;
        Ok(Self {
            schema,
            definition,
            entries,
        })
    }

    /// Reads the message that starts at `at`.
    pub(super) fn parse(
        schema: &'s Schema,
        definition: usize,
        bytes: &[u8],
        at: usize,
    ) -> Result<Self> {
        Self::read(schema, definition, bytes, &mut Reader::at(bytes, at))
    }

    fn index(&self, name: &str) -> Result<usize> {
        self.schema
            .field(Some(self.definition), name)
            .ok_or(Malformed)
    }

    /// The definition of a field's type, for a field that holds messages or structs.
    fn type_of(&self, name: &str) -> Result<usize> {
        let field = &self.schema.definitions[self.definition].fields[self.index(name)?];
        usize::try_from(field.ty).map_err(|_| Malformed)
    }

    pub(super) fn get(&self, name: &str) -> Option<&[u8]> {
        let index = self.index(name).ok()?;
        self.entries
            .iter()
            .find(|(at, _)| *at == index)
            .map(|(_, value)| value.as_slice())
    }

    /// Gives a field an encoded value. Fails for a field the file's schema does not have.
    pub(super) fn set(&mut self, name: &str, value: Vec<u8>) -> Result<()> {
        let index = self.index(name)?;
        match self.entries.iter_mut().find(|(at, _)| *at == index) {
            Some(entry) => entry.1 = value,
            None => self.entries.push((index, value)),
        }
        Ok(())
    }

    pub(super) fn remove(&mut self, name: &str) {
        if let Ok(index) = self.index(name) {
            self.entries.retain(|(at, _)| *at != index);
        }
    }

    /// Gives each field this message sets the value `after` has for it, where that is not the
    /// value `before` had: none where `after` leaves it out. Whether any changed.
    pub(super) fn follow(&mut self, before: &Self, after: &Self) -> bool {
        let value = |of: &Self, at: usize| {
            of.entries
                .iter()
                .find(|(index, _)| *index == at)
                .map(|(_, value)| value.clone())
        };
        let mut changed = false;
        self.entries.retain_mut(|(index, held)| {
            let now = value(after, *index);
            if value(before, *index) == now {
                return true;
            }
            match now {
                Some(now) => {
                    changed |= *held != now;
                    *held = now;
                    true
                }
                None => {
                    changed = true;
                    false
                }
            }
        });
        changed
    }

    /// Gives this message every field `other` sets but those of `except`.
    pub(super) fn overlay(&mut self, other: &Self, except: &[&str]) {
        let fields = &self.schema.definitions[self.definition].fields;
        for (index, value) in &other.entries {
            if except.contains(&fields[*index].name.as_str()) {
                continue;
            }
            match self.entries.iter_mut().find(|(at, _)| at == index) {
                Some(entry) => entry.1.clone_from(value),
                None => self.entries.push((*index, value.clone())),
            }
        }
    }

    /// The message a field holds, empty where the field is not set.
    pub(super) fn child(&self, name: &str) -> Result<Self> {
        let definition = self.type_of(name)?;
        match self.get(name) {
            Some(bytes) => Self::parse(self.schema, definition, bytes, 0),
            None => Ok(Self::empty(self.schema, definition)),
        }
    }

    /// An empty message of the type a field holds.
    pub(super) fn blank(&self, name: &str) -> Result<Self> {
        Ok(Self::empty(self.schema, self.type_of(name)?))
    }

    /// The messages an array field holds, none where the field is not set.
    pub(super) fn list(&self, name: &str) -> Result<Vec<Self>> {
        let definition = self.type_of(name)?;
        let Some(bytes) = self.get(name) else {
            return Ok(Vec::new());
        };
        let mut reader = Reader::new(bytes);
        let count = reader.varuint()?;
        (0..count)
            .map(|_| Self::read(self.schema, definition, bytes, &mut reader))
            .collect()
    }

    pub(super) fn set_list(&mut self, name: &str, items: &[Self]) -> Result<()> {
        let mut bytes = Vec::new();
        count(&mut bytes, items.len())?;
        for item in items {
            bytes.extend(item.encode());
        }
        self.set(name, bytes)
    }

    /// The value of a member of the enum a field holds.
    pub(super) fn member(&self, name: &str, member: &str) -> Option<u32> {
        self.schema
            .enum_value(Some(self.type_of(name).ok()?), member)
    }

    pub(super) fn encode(&self) -> Vec<u8> {
        let fields = &self.schema.definitions[self.definition].fields;
        let mut bytes = Vec::new();
        for (index, value) in &self.entries {
            varuint(&mut bytes, fields[*index].id);
            bytes.extend_from_slice(value);
        }
        bytes.push(0);
        bytes
    }
}

pub(super) fn varuint(bytes: &mut Vec<u8>, mut value: u32) {
    while value > 127 {
        bytes.push(value.to_le_bytes()[0] | 128);
        value >>= 7;
    }
    bytes.push(value.to_le_bytes()[0]);
}

/// An array's length.
pub(super) fn count(bytes: &mut Vec<u8>, length: usize) -> Result<()> {
    varuint(bytes, u32::try_from(length).map_err(|_| Malformed)?);
    Ok(())
}

/// Floats one after another, which is also how a struct of floats is written. Kiwi writes zero
/// as one byte and any other value with its exponent moved to the front.
pub(super) fn floats(values: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::new();
    for value in values {
        let bits = value.to_bits().rotate_left(9);
        if bits.to_le_bytes()[0] == 0 {
            bytes.push(0);
        } else {
            bytes.extend(bits.to_le_bytes());
        }
    }
    bytes
}

/// A signed number, as kiwi writes one: its sign in the lowest bit.
pub(super) fn signed(value: i32) -> Vec<u8> {
    let mut bytes = Vec::new();
    varuint(&mut bytes, ((value << 1) ^ (value >> 31)).cast_unsigned());
    bytes
}

pub(super) fn boolean(value: bool) -> Vec<u8> {
    vec![u8::from(value)]
}

pub(super) fn string(value: &str) -> Vec<u8> {
    let mut bytes: Vec<u8> = value.bytes().filter(|&byte| byte != 0).collect();
    bytes.push(0);
    bytes
}
