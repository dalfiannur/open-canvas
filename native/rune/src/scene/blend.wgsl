// The blend modes the GPU's fixed blend functions cannot do, by the W3C compositing formulas,
// numbered as `blend.rs` passes them.

fn luminosity(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.3, 0.59, 0.11));
}

fn with_luminosity(c: vec3<f32>, l: f32) -> vec3<f32> {
    var out = c + vec3<f32>(l - luminosity(c));
    let lo = min(out.r, min(out.g, out.b));
    let hi = max(out.r, max(out.g, out.b));
    let at = vec3<f32>(l);
    if (lo < 0.0) {
        out = at + (out - at) * (l / (l - lo));
    }
    if (hi > 1.0) {
        out = at + (out - at) * ((1.0 - l) / (hi - l));
    }
    return out;
}

fn saturation(c: vec3<f32>) -> f32 {
    return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
}

fn with_saturation(c: vec3<f32>, s: f32) -> vec3<f32> {
    let range = saturation(c);
    if (range <= 0.0) {
        return vec3<f32>(0.0);
    }
    return (c - vec3<f32>(min(c.r, min(c.g, c.b)))) * (s / range);
}

fn hard_light(b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
    let lifted = 2.0 * s - vec3<f32>(1.0);
    return select(b + lifted - b * lifted, b * 2.0 * s, s <= vec3<f32>(0.5));
}

fn soft_light(b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
    let d = select(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, b <= vec3<f32>(0.25));
    return select(
        b + (2.0 * s - 1.0) * (d - b),
        b - (1.0 - 2.0 * s) * b * (1.0 - b),
        s <= vec3<f32>(0.5),
    );
}

fn color_dodge(b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
    let lit = min(vec3<f32>(1.0), b / max(vec3<f32>(1.0) - s, vec3<f32>(0.000001)));
    return select(select(lit, vec3<f32>(1.0), s >= vec3<f32>(1.0)), vec3<f32>(0.0), b <= vec3<f32>(0.0));
}

fn color_burn(b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
    let burnt = vec3<f32>(1.0) - min(vec3<f32>(1.0), (1.0 - b) / max(s, vec3<f32>(0.000001)));
    return select(select(burnt, vec3<f32>(0.0), s <= vec3<f32>(0.0)), vec3<f32>(1.0), b >= vec3<f32>(1.0));
}

fn blend(mode: u32, b: vec3<f32>, s: vec3<f32>) -> vec3<f32> {
    if (mode == 0u) { return min(b, s); }
    if (mode == 1u) { return color_burn(b, s); }
    if (mode == 2u) { return max(b + s - vec3<f32>(1.0), vec3<f32>(0.0)); }
    if (mode == 3u) { return color_dodge(b, s); }
    if (mode == 4u) { return hard_light(s, b); }
    if (mode == 5u) { return soft_light(b, s); }
    if (mode == 6u) { return hard_light(b, s); }
    if (mode == 7u) { return abs(b - s); }
    if (mode == 8u) { return b + s - 2.0 * b * s; }
    if (mode == 9u) { return with_luminosity(with_saturation(s, saturation(b)), luminosity(b)); }
    if (mode == 10u) { return with_luminosity(with_saturation(b, saturation(s)), luminosity(b)); }
    if (mode == 11u) { return with_luminosity(s, luminosity(b)); }
    return with_luminosity(b, luminosity(s));
}

@fragment
fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> {
    let src = rune_sample_srgb(in.uv);
    if (src.a <= 0.0) {
        return vec4<f32>(0.0);
    }
    let under = rune_to_srgb(rune_backdrop(in.pos));
    // Over nothing a mode changes nothing, so it mixes in as much as something lies under.
    let mixed = mix(src.rgb, blend(u32(rune_param(0u)), under.rgb, src.rgb), under.a);
    return rune_from_srgb(vec4<f32>(mixed, src.a));
}
