//! Compositing items onto what is under them: by the GPU's blend functions where they can, and
//! by a shader reading the backdrop for the other modes.

use std::sync::LazyLock;

use open_pencil_native_model::compose::Blend;
use rune::{BlendMode, El, ElementShader, ShaderSpec, ShaderUniforms, el};

use super::cull::Bounds;

static FORMULAS: LazyLock<ShaderSpec> =
    LazyLock::new(|| ShaderSpec::new(include_str!("blend.wgsl")));

/// How Rune draws a blend: a mode of its own, or a formula of `blend.wgsl` by number.
enum Composite {
    Fixed(BlendMode),
    Formula(u16),
}

fn composite(blend: Blend) -> Composite {
    match blend {
        Blend::Normal => Composite::Fixed(BlendMode::Normal),
        Blend::Multiply => Composite::Fixed(BlendMode::Multiply),
        Blend::Screen => Composite::Fixed(BlendMode::Screen),
        Blend::Lighten => Composite::Fixed(BlendMode::Lighten),
        Blend::Add => Composite::Fixed(BlendMode::PlusLighter),
        Blend::Darken => Composite::Formula(0),
        Blend::ColorBurn => Composite::Formula(1),
        Blend::LinearBurn => Composite::Formula(2),
        Blend::ColorDodge => Composite::Formula(3),
        Blend::Overlay => Composite::Formula(4),
        Blend::SoftLight => Composite::Formula(5),
        Blend::HardLight => Composite::Formula(6),
        Blend::Difference => Composite::Formula(7),
        Blend::Exclusion => Composite::Formula(8),
        Blend::Hue => Composite::Formula(9),
        Blend::Saturation => Composite::Formula(10),
        Blend::Color => Composite::Formula(11),
        Blend::Luminosity => Composite::Formula(12),
    }
}

/// The element compositing `children`, placed in a picture of `size`, as `blend` says; none of
/// them paints past `bounds`.
pub(super) fn blended_el(blend: Blend, bounds: Bounds, size: (f32, f32), children: Vec<El>) -> El {
    let picture = el().size(size.0, size.1).children(children);
    match composite(blend) {
        Composite::Fixed(mode) => picture.absolute(0.0, 0.0).blend_mode(mode),
        // A shader works on a texture as large as its element, so it takes no more than it must.
        Composite::Formula(number) => {
            let [left, top] = [bounds[0].floor(), bounds[1].floor()];
            let shader = ElementShader::new(&*FORMULAS)
                .uniforms(ShaderUniforms::new().f32(f32::from(number)))
                .backdrop(true);
            el().absolute(left, top)
                .size(bounds[2].ceil() - left, bounds[3].ceil() - top)
                .shader(shader)
                .child(picture.absolute(-left, -top))
        }
    }
}
