//! A layer's fills and effects as the scene graph holds them, converted from the paints and
//! effects of its `.fig` record as `convertFills` and `convertEffects` do
//! (`packages/fig/src/node-change/paint.ts`).
//!
//! A color a paint binds to a variable keeps the color the record saved; the variables a layer
//! takes are applied afterwards, by `bindings`. The reader's hook for resolving one while
//! converting (`setVariableColorResolver`) is set only by its tests, so the crate leaves it out.

use open_pencil_fig::model::{
    AssetRef, Color, ColorStop, Effect, EffectType, Matrix, Paint, PaintFilterMessage, Vector,
};
use serde::Serialize;
use serde_json::Value as Json;

use crate::records::{id_of, kiwi_name, modeled_effect_type};

/// The most Figma lets a grain size be on either axis (`MAX_GRAIN_SIZE`).
const MAX_GRAIN_SIZE: f64 = 100.0;

/// Figma keeps contrast at 0.3 of the plugin API's value (`PAINT_FILTER_CONTRAST`).
const PAINT_FILTER_CONTRAST: f64 = 0.3;

/// A black that is not see-through, which a paint or effect without a color has (`BLACK`).
const BLACK: Color = Color {
    r: 0.0,
    g: 0.0,
    b: 0.0,
    a: 1.0,
};

/// A paint's image adjustments, by the plugin API's names for them.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ImageFilters {
    #[serde(skip_serializing_if = "Option::is_none")]
    exposure: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    contrast: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    saturation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tint: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    highlights: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shadows: Option<f64>,
}

/// A saved number as a truthy test reads it: not 0, and a number. An adjustment the scene graph
/// keeps is one, and so is a paint's scale, spacing, and rotation.
fn truthy(value: Option<f64>) -> Option<f64> {
    value.filter(|value| *value != 0.0 && !value.is_nan())
}

/// The adjustments a paint sets (`renameAdjustments`); none when each is 0 or missing. The schema
/// has no saturation, and `vibrance` is its one saturation adjustment.
fn image_filters(filter: Option<&PaintFilterMessage>) -> Option<ImageFilters> {
    let filter = filter?;
    let filters = ImageFilters {
        exposure: truthy(filter.exposure),
        contrast: truthy(filter.contrast).map(|value| value / PAINT_FILTER_CONTRAST),
        saturation: truthy(filter.vibrance),
        temperature: truthy(filter.temperature),
        tint: truthy(filter.tint),
        highlights: truthy(filter.highlights),
        shadows: truthy(filter.shadows),
    };
    let none = [
        filters.exposure,
        filters.contrast,
        filters.saturation,
        filters.temperature,
        filters.tint,
        filters.highlights,
        filters.shadows,
    ]
    .iter()
    .all(Option::is_none);
    (!none).then_some(filters)
}

/// A shader's saved asset, by the names the scene graph copies it under.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AssetReference {
    #[serde(skip_serializing_if = "Option::is_none")]
    key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
}

impl From<&AssetRef> for AssetReference {
    fn from(asset: &AssetRef) -> Self {
        Self {
            key: asset.key.clone(),
            version: asset.version.clone(),
        }
    }
}

/// One paint, whether it ends up a fill or a stroke.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fill {
    #[serde(rename = "type")]
    pub kind: String,
    pub color: Color,
    pub opacity: f64,
    pub visible: bool,
    pub blend_mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    gradient_stops: Option<Vec<ColorStop>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gradient_transform: Option<Matrix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    video_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_scale_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_transform: Option<Matrix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    filters: Option<ImageFilters>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_node_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pattern_spacing: Option<Vector>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pattern_tile_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    vertical_alignment: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    horizontal_alignment: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    noise_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    density: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    noise_size: Option<Vector>,
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_effect_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_effect_asset_ref: Option<AssetReference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    component_prop_assignments: Option<Json>,
}

/// A color the scene graph holds: black where the record has none (`normalizeColor`).
fn color_of(color: Option<&Color>) -> Color {
    color.cloned().unwrap_or(BLACK)
}

/// A hash as the lowercase hex the scene graph names an image or video by; none for an empty one.
fn hex(hash: Option<&[u8]>) -> Option<String> {
    use std::fmt::Write;
    let hash = hash?;
    (!hash.is_empty()).then(|| {
        hash.iter().fold(String::new(), |mut text, byte| {
            let _ = write!(text, "{byte:02x}");
            text
        })
    })
}

/// One paint as the scene graph's paint (`convertPaint`).
#[must_use]
pub fn convert_paint(paint: &Paint) -> Fill {
    let kind = paint.r#type.as_ref().map(kiwi_name).unwrap_or_default();
    let mut fill = Fill {
        color: color_of(paint.color.as_ref()),
        opacity: paint.opacity.unwrap_or(1.0),
        visible: paint.visible.unwrap_or(true),
        blend_mode: paint
            .blend_mode
            .as_ref()
            .map_or_else(|| "NORMAL".to_owned(), kiwi_name),
        gradient_stops: None,
        gradient_transform: None,
        image_hash: None,
        video_hash: None,
        image_scale_mode: None,
        image_transform: None,
        image_rotation: None,
        filters: None,
        source_node_id: paint.source_node_id.as_ref().map(id_of),
        scale: truthy(paint.scale),
        spacing: truthy(paint.spacing),
        pattern_spacing: paint.pattern_spacing.clone(),
        pattern_tile_type: paint.pattern_tile_type.as_ref().map(kiwi_name),
        vertical_alignment: paint.vertical_alignment.as_ref().map(kiwi_name),
        horizontal_alignment: paint.horizontal_alignment.as_ref().map(kiwi_name),
        noise_type: paint.noise_type.as_ref().map(kiwi_name),
        density: paint.density,
        noise_size: paint.noise_size.clone(),
        custom_effect_id: None,
        custom_effect_asset_ref: None,
        component_prop_assignments: paint
            .component_prop_assignments
            .as_ref()
            .and_then(|assignments| serde_json::to_value(assignments).ok()),
        kind,
    };
    if fill.kind.starts_with("GRADIENT")
        && let Some(stops) = &paint.stops
    {
        fill.gradient_stops = Some(stops.clone());
        fill.gradient_transform = paint.transform.clone();
    }
    if fill.kind == "IMAGE" || fill.kind == "VIDEO" {
        fill.image_hash = hex(paint
            .image
            .as_ref()
            .and_then(|image| image.hash.as_deref().map(Vec::as_slice)));
        if fill.kind == "VIDEO" {
            fill.video_hash = hex(paint
                .video
                .as_ref()
                .and_then(|video| video.hash.as_deref().map(Vec::as_slice)));
        }
        // A `.fig` file stores a crop as a stretch.
        let mode = match paint.image_scale_mode.as_ref().map(kiwi_name).as_deref() {
            Some("STRETCH") => "CROP".to_owned(),
            Some(other) => other.to_owned(),
            None => "FILL".to_owned(),
        };
        // Figma writes an identity transform for Fill, Fit and Tile, and ignores what a Tile
        // keeps from an earlier crop; only a crop places the image by it.
        if mode == "CROP" {
            fill.image_transform = paint.transform.clone();
        }
        fill.image_scale_mode = Some(mode);
        fill.image_rotation = truthy(paint.rotation);
        fill.filters = image_filters(paint.paint_filter.as_deref());
    }
    let id = paint.custom_effect_id.as_deref();
    if let Some(guid) = id.and_then(|id| id.guid.as_ref()) {
        fill.custom_effect_id = Some(id_of(guid));
    } else if let Some(asset) = id.and_then(|id| id.asset_ref.as_deref()) {
        fill.custom_effect_asset_ref = Some(asset.into());
    }
    fill
}

/// A record's fills.
#[must_use]
pub fn convert_fills(paints: Option<&Vec<Paint>>) -> Vec<Fill> {
    paints.map_or_else(Vec::new, |paints| {
        paints.iter().map(convert_paint).collect()
    })
}

/// A paint as a stroke: the paint, with how the layer strokes it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stroke {
    #[serde(flatten)]
    fill: Fill,
    weight: f64,
    align: &'static str,
    cap: String,
    join: String,
    dash_pattern: Vec<f64>,
}

/// How a layer strokes its paints (`convertStrokes`).
pub struct StrokeStyle<'a> {
    pub weight: f64,
    pub align: &'static str,
    pub cap: &'a str,
    pub join: &'a str,
    pub dash_pattern: &'a [f64],
}

/// A record's strokes: each stroke paint with the layer's weight, alignment, caps, join, and dashes.
#[must_use]
pub fn convert_strokes(paints: Option<&Vec<Paint>>, style: &StrokeStyle) -> Vec<Stroke> {
    paints.map_or_else(Vec::new, |paints| {
        paints
            .iter()
            .map(|paint| Stroke {
                fill: convert_paint(paint),
                weight: style.weight,
                align: style.align,
                cap: style.cap.to_owned(),
                join: style.join.to_owned(),
                dash_pattern: style.dash_pattern.to_vec(),
            })
            .collect()
    })
}

/// A lens a glass effect draws with.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlassParams {
    refraction: f64,
    depth: f64,
    light_angle: f64,
    light_intensity: f64,
    dispersion: f64,
}

/// A noise effect's grain.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoiseParams {
    noise_type: String,
    noise_size: Vector,
    density: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    secondary_color: Option<Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed: Option<u32>,
}

/// A grain effect's texture.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureParams {
    noise_size: Vector,
    clip_to_shape: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed: Option<u32>,
}

/// A progressive blur's ramp.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressiveBlur {
    start_radius: f64,
    start_offset: Vector,
    end_offset: Vector,
}

/// One effect of a layer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerEffect {
    #[serde(rename = "type")]
    kind: &'static str,
    color: Color,
    offset: Vector,
    radius: f64,
    spread: f64,
    visible: bool,
    blend_mode: String,
    show_shadow_behind_node: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    glass: Option<GlassParams>,
    #[serde(skip_serializing_if = "Option::is_none")]
    noise: Option<NoiseParams>,
    #[serde(skip_serializing_if = "Option::is_none")]
    texture: Option<TextureParams>,
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_effect_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    custom_effect_asset_ref: Option<AssetReference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    component_prop_assignments: Option<Json>,
    #[serde(skip_serializing_if = "Option::is_none")]
    progressive: Option<ProgressiveBlur>,
}

/// `value` held within `min..=max`, or `fallback` where a file stores no number there
/// (`finiteWithin`).
fn finite_within(value: Option<f64>, fallback: f64, min: f64, max: f64) -> f64 {
    value
        .filter(|value| value.is_finite())
        .map_or(fallback, |value| value.clamp(min, max))
}

fn grain_size(size: Option<&Vector>, fallback: (f64, f64)) -> Vector {
    Vector {
        x: finite_within(size.map(|size| size.x), fallback.0, 0.0, MAX_GRAIN_SIZE),
        y: finite_within(size.map(|size| size.y), fallback.1, 0.0, MAX_GRAIN_SIZE),
    }
}

fn glass(effect: &Effect) -> GlassParams {
    GlassParams {
        refraction: effect.refraction_intensity.unwrap_or(0.0),
        depth: effect.refraction_radius.unwrap_or(1.0),
        light_angle: effect.specular_angle.unwrap_or(0.0),
        light_intensity: effect.specular_intensity.unwrap_or(0.0),
        dispersion: effect.chromatic_aberration.unwrap_or(0.0),
    }
}

fn noise(effect: &Effect) -> NoiseParams {
    let noise_type = effect
        .noise_type
        .as_ref()
        .map_or_else(|| "MONOTONE".to_owned(), kiwi_name);
    NoiseParams {
        // A duotone without a second color draws both tones in its first.
        secondary_color: (noise_type == "DUOTONE")
            .then(|| color_of(effect.secondary_color.as_ref().or(effect.color.as_ref()))),
        opacity: (noise_type == "MULTITONE").then(|| finite_within(effect.opacity, 1.0, 0.0, 1.0)),
        noise_size: grain_size(effect.noise_size.as_ref(), (1.0, 1.0)),
        density: finite_within(effect.density, 0.0, 0.0, 1.0),
        seed: effect.seed,
        noise_type,
    }
}

fn texture(effect: &Effect) -> TextureParams {
    TextureParams {
        noise_size: grain_size(effect.noise_size.as_ref(), (1.0, 1.0)),
        clip_to_shape: effect.clip_to_shape.unwrap_or(true),
        seed: effect.seed,
    }
}

fn progressive(effect: &Effect) -> ProgressiveBlur {
    ProgressiveBlur {
        start_radius: effect.start_radius.unwrap_or(0.0),
        start_offset: effect
            .start_offset
            .clone()
            .unwrap_or(Vector { x: 0.5, y: 0.0 }),
        end_offset: effect
            .end_offset
            .clone()
            .unwrap_or(Vector { x: 0.5, y: 1.0 }),
    }
}

fn is_blur(kind: Option<&EffectType>) -> bool {
    matches!(
        kind,
        Some(EffectType::ForegroundBlur | EffectType::BackgroundBlur)
    )
}

/// A record's effects as the scene graph models them (`convertEffects`); the types it does not
/// model, such as a repeat, stay out.
#[must_use]
pub fn convert_effects(effects: Option<&Vec<Effect>>) -> Vec<LayerEffect> {
    let Some(effects) = effects else {
        return Vec::new();
    };
    effects
        .iter()
        .filter_map(|effect| {
            let kind = modeled_effect_type(effect.r#type.as_ref())?;
            let mut converted = LayerEffect {
                kind,
                color: color_of(effect.color.as_ref()),
                offset: effect.offset.clone().unwrap_or(Vector { x: 0.0, y: 0.0 }),
                radius: effect.radius.unwrap_or(0.0),
                spread: effect.spread.unwrap_or(0.0),
                visible: effect.visible.unwrap_or(true),
                blend_mode: effect
                    .blend_mode
                    .as_ref()
                    .map_or_else(|| "NORMAL".to_owned(), kiwi_name),
                show_shadow_behind_node: effect.show_shadow_behind_node.unwrap_or(true),
                glass: (kind == "GLASS").then(|| glass(effect)),
                noise: (kind == "NOISE").then(|| noise(effect)),
                texture: (kind == "TEXTURE").then(|| texture(effect)),
                custom_effect_id: None,
                custom_effect_asset_ref: None,
                component_prop_assignments: None,
                progressive: (kiwi_name(&effect.blur_op_type) == "PROGRESSIVE"
                    && is_blur(effect.r#type.as_ref()))
                .then(|| progressive(effect)),
            };
            if kind == "SHADER" {
                let id = effect.custom_effect_id.as_deref();
                if let Some(guid) = id.and_then(|id| id.guid.as_ref()) {
                    converted.custom_effect_id = Some(id_of(guid));
                } else if let Some(asset) = id.and_then(|id| id.asset_ref.as_deref()) {
                    converted.custom_effect_asset_ref = Some(asset.into());
                }
                converted.component_prop_assignments = effect
                    .component_prop_assignments
                    .as_ref()
                    .and_then(|assignments| serde_json::to_value(assignments).ok());
            }
            Some(converted)
        })
        .collect()
}
