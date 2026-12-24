//! Raw deflate with a size limit shared by everything a file unpacks, so a small crafted file
//! with many diagrams or image chunks cannot exhaust memory.

use miniz_oxide::inflate::decompress_to_vec_with_limit;

use crate::Error;

/// What is left of a file's unpacking allowance, shared by every part it unpacks.
#[derive(Debug, Clone, Copy)]
pub struct Budget {
    remaining: i64,
}

impl Budget {
    pub fn new(bytes: usize) -> Self {
        Self {
            remaining: i64::try_from(bytes).unwrap_or(i64::MAX),
        }
    }

    /// Raw deflate, charged to the budget; an error once the file would unpack to more than it
    /// allows, or when the data is damaged. What it unpacked before failing is charged too.
    pub fn inflate(&mut self, data: &[u8]) -> Result<Vec<u8>, Error> {
        if data.is_empty() {
            return Ok(Vec::new());
        }
        let limit = usize::try_from(self.remaining.max(0)).unwrap_or(usize::MAX);
        match decompress_to_vec_with_limit(data, limit) {
            Ok(output) => {
                self.charge(output.len());
                Ok(output)
            }
            Err(error) => {
                self.charge(error.output.len());
                Err(Error::new(format!(
                    "Could not unpack the data: {:?}",
                    error.status
                )))
            }
        }
    }

    fn charge(&mut self, bytes: usize) {
        self.remaining -= i64::try_from(bytes).unwrap_or(i64::MAX);
    }
}

#[cfg(test)]
mod tests {
    use miniz_oxide::deflate::compress_to_vec;

    use super::*;

    #[test]
    fn charges_each_part_to_one_allowance() {
        let packed = compress_to_vec(&[b'x'; 600], 6);
        let mut budget = Budget::new(1000);
        assert_eq!(
            budget.inflate(&packed).map(|bytes| bytes.len()).ok(),
            Some(600)
        );
        assert!(budget.inflate(&packed).is_err());
        // Once the allowance is gone, nothing more unpacks, though nothing in is nothing out.
        assert!(budget.inflate(&packed).is_err());
        assert_eq!(budget.inflate(&[]).ok(), Some(Vec::new()));
    }

    #[test]
    fn refuses_damaged_data() {
        assert!(Budget::new(1000).inflate(b"not deflate at all").is_err());
    }
}
