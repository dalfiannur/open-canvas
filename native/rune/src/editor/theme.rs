//! Figma's colors and control sizes, light and dark, over the kit's neutral theme.

use rune::{Color, Shadow, TextStyle};
use rune_kit_core::{CheckboxColors, FieldMetrics, Kit, SegmentedLook, SegmentedMetrics};

/// Which colors the window takes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Theme {
    /// The system's light or dark, as Figma follows it.
    #[default]
    System,
    Light,
    Dark,
}

impl Theme {
    pub(super) fn dark(self, system_dark: bool) -> bool {
        match self {
            Self::System => system_dark,
            Self::Light => false,
            Self::Dark => true,
        }
    }
}

/// The colors the window draws with that the kit has no token for.
#[derive(Debug, Clone, Copy)]
pub(super) struct Tokens {
    /// The panels, menus, and toolbar.
    pub panel: Color,
    /// An input's and a quiet button's fill.
    pub field: Color,
    pub border: Color,
    pub hover: Color,
    pub text: Color,
    pub muted: Color,
    pub faint: Color,
    pub brand: Color,
    /// A selected row of the layer tree.
    pub selected: Color,
    /// A toggle that is on.
    pub toggled: Color,
    pub canvas: Color,
    /// Components and their instances.
    pub component: Color,
}

impl Tokens {
    pub(super) fn new(dark: bool) -> Self {
        let black = Color::BLACK;
        let white = Color::WHITE;
        if dark {
            Self {
                panel: Color::srgb(0x2c_2c2c),
                field: Color::srgb(0x38_3838),
                border: Color::srgb(0x44_4444),
                hover: white.alpha(0.06),
                text: white,
                muted: white.alpha(0.65),
                faint: white.alpha(0.4),
                brand: Color::srgb(0x0c_8ce9),
                selected: Color::srgb(0x39_4360),
                toggled: Color::srgb(0x39_4360),
                canvas: Color::srgb(0x1e_1e1e),
                component: Color::srgb(0xc4_a7ff),
            }
        } else {
            Self {
                panel: white,
                field: Color::srgb(0xf5_f5f5),
                border: Color::srgb(0xe6_e6e6),
                hover: black.alpha(0.04),
                text: black.alpha(0.9),
                muted: black.alpha(0.55),
                faint: black.alpha(0.3),
                brand: Color::srgb(0x0d_99ff),
                selected: Color::srgb(0xe5_f4ff),
                toggled: Color::srgb(0xe5_f4ff),
                canvas: Color::srgb(0xf5_f5f5),
                component: Color::srgb(0x86_38e5),
            }
        }
    }
}

/// The interface's text: Figma's 11 point.
pub(super) const TEXT: TextStyle = TextStyle::new(11.0, 400.0).lh(16.0);
/// Section titles and the file's name.
pub(super) const STRONG: TextStyle = TextStyle::new(11.0, 600.0).lh(16.0);

/// The shadow under what floats over the canvas.
pub(super) fn floating_shadow() -> [Shadow; 2] {
    let cast = |y: f32, blur: f32, alpha: f32| Shadow {
        y,
        blur,
        color: Color::BLACK.alpha(alpha),
        ..Shadow::default()
    };
    [cast(2.0, 5.0, 0.15), cast(0.0, 1.0, 0.12)]
}

/// The kit's components in Figma's colors and sizes.
pub(super) fn kit(dark: bool) -> Kit {
    let t = Tokens::new(dark);
    let mut kit = Kit::neutral(dark);
    let c = &mut kit.c;
    // Fields fill with `bg_base`; the panels paint their own.
    c.bg_base = t.field;
    c.bg_button_neutral = t.field;
    c.surface_weak = t.field;
    c.surface_base = t.field;
    c.page = t.panel;
    c.bg_deep = t.panel;
    c.layer_01 = t.panel;
    c.layer_02 = t.field;
    c.layer_03 = t.selected;
    c.bg_accent = t.brand;
    c.submit_fg = Color::WHITE;
    c.submit_icon = Color::WHITE;
    c.submit_hover = Color::BLACK.alpha(0.1);
    c.submit_highlight = Color::WHITE.alpha(0.0);
    c.text_base = t.text;
    c.text_strong = t.text;
    c.text_muted = t.muted;
    c.text_weak = t.muted;
    c.text_faint = t.faint;
    c.text_accent = t.brand;
    c.icon_base = t.text;
    c.icon_muted = t.muted;
    c.icon_faint = t.faint;
    c.icon_accent = t.brand;
    c.border_weak = t.border;
    c.border_muted = t.border;
    c.border_base = t.border;
    c.border_strong = t.border;
    c.border_focus = t.brand;
    c.hover = t.hover;
    kit.elevation = kit.elevation.clone().with_input(Vec::new());
    kit.elevation.floating = floating_shadow().to_vec();
    kit.elevation.button_neutral = Vec::new();
    kit.ty.ui = TEXT;
    kit.ty.ui_medium = TextStyle {
        weight: 500.0,
        ..TEXT
    };
    kit.ty.ui_compact = TEXT;
    kit.ty.text_small = TEXT;
    kit.ty.text_small_medium = TextStyle {
        weight: 500.0,
        ..TEXT
    };
    kit.ty.text_xsmall = TEXT;
    kit.ty.text_xsmall_medium = TextStyle {
        weight: 500.0,
        ..TEXT
    };
    kit.radius.sm = 4.0;
    kit.radius.md = 5.0;
    kit.radius.lg = 8.0;
    kit.radius.xl = 13.0;
    kit.metrics.field = Some(FieldMetrics {
        height: 24.0,
        large_height: 32.0,
        padding_x: 6.0,
        radius: 5.0,
        focus_width: 1.0,
        focus_offset: -1.0,
    });
    kit.metrics.segmented = Some(SegmentedMetrics {
        height: 24.0,
        padding_x: 4.0,
        radius: 5.0,
        inset: 0.0,
        gap: 0.0,
    });
    kit.metrics.segmented_look = Some(SegmentedLook {
        track_fill: t.field,
        track_border_width: 0.0,
        indicator_fill: t.panel,
        indicator_border_width: 1.0,
        indicator_border_color: t.border,
        ..SegmentedLook::kit(&kit)
    });
    kit.metrics.checkbox = Some(CheckboxColors {
        fill: t.brand,
        border: t.brand,
        mark: Color::WHITE,
        unchecked_fill: Some(t.field),
        unchecked_border: Some(t.border),
        size: 14.0,
        radius: 3.0,
        border_width: 1.0,
    });
    kit
}
