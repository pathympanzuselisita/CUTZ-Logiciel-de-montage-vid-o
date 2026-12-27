vec4 fx(vec2 uv) {
  vec4 s = tex(uv);
  float l = luma(s.rgb);
  vec3 dark = hsv(vec3(hue, 0.9, 0.25)), light = hsv(vec3(fract(hue + 0.45), 0.35, 1.0));
  return vec4(mix(s.rgb, mix(dark * s.a, light, l), amount), s.a);
}
