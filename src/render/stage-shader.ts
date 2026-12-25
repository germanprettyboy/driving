export const VERTEX = `
  in vec2 aPosition;
  in vec2 aUV;
  out vec2 vShare;
  uniform vec4 uRect;
  void main() {
    gl_Position = vec4(uRect.xy + aPosition * uRect.zw, 0.0, 1.0);
    vShare = aUV;
  }
`;

/**
 * Enlarges the low-resolution pictures and lights them. Every art pixel stays a hard square; only where its edge falls
 * inside a screen pixel (while zooming) that one screen pixel is mixed. At whole-number scale this is exactly
 * nearest-neighbour. Whatever is worked out here is worked out per art pixel, so that nothing looks finer than the art.
 *
 * Coverage of the ground tells what a pixel is: water, or hard ground that shines when wet. Leaves are marked in the same
 * way among the roofs (`city/draw.ts`).
 */
export const FRAGMENT = `
  in vec2 vShare;
  out vec4 finalColor;
  uniform sampler2D uGround;
  uniform sampler2D uActors;
  uniform sampler2D uShade;
  uniform sampler2D uRoofs;
  uniform sampler2D uSky;
  uniform sampler2D uLight;
  uniform sampler2D uNoise;
  uniform vec4 uStill;
  uniform vec4 uMoving;
  uniform vec2 uTextureSize;
  uniform vec4 uLightPlace;
  uniform float uSharpness;
  uniform float uShadeStrength;
  uniform vec2 uBlur;
  uniform vec2 uOrigin;
  uniform vec3 uGroundTone;
  uniform vec3 uRoofTone;
  uniform float uTime;
  uniform float uDark;
  uniform float uMist;
  uniform float uSun;
  uniform float uRain;
  uniform float uWet;
  uniform float uSnow;
  uniform float uCover;
  uniform float uCloud;
  uniform float uWind;
  uniform float uAlive;
  uniform int uLook;
  uniform vec4 uOpen;
  uniform vec2 uAhead;
  const int LOOKS = 8;

  float grey(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }

  vec2 crispTexel(vec4 region) {
    vec2 texel = region.xy + vShare * region.zw;
    vec2 seam = floor(texel + 0.5);
    return seam + clamp((texel - seam) * uSharpness, -0.5, 0.5);
  }

  /** Which pixel of a square of 2 x 2 comes first, second, third, fourth, in quarters. Arrays with values do not exist in this version of the language. */
  float rank(vec2 pixel) {
    vec2 at = floor(pixel);
    return fract(at.x / 2.0 + at.y * at.y * 0.75);
  }

  /** Crowns and roofs open up around the car of the player and ahead of it, so that nobody drives blind. 1 where they stay, thinning out in whole art pixels. */
  float kept(vec2 still, vec2 world) {
    if (uOpen.z <= 0.0) return 1.0;
    vec2 away = floor(still) + 0.5 - uOpen.xy;
    vec2 along = vec2(dot(away, uAhead), dot(away, vec2(-uAhead.y, uAhead.x))) / uOpen.wz;
    float cover = smoothstep(0.58, 1.0, length(along));
    vec2 cell = mod(world, 4.0);
    return step(rank(cell * 0.5) / 4.0 + rank(cell) + 0.5 / 16.0, cover);
  }

  /** Everything without light, for outlines. */
  vec3 plainly(vec2 still, vec2 moving) {
    vec4 roofs = texture(uRoofs, still / uTextureSize) * kept(still, floor(still) + uOrigin);
    vec4 actors = texture(uActors, moving / uTextureSize);
    return roofs.rgb + (actors.rgb + texture(uGround, still / uTextureSize).rgb * (1.0 - actors.a)) * (1.0 - roofs.a);
  }

  bool leafy(vec4 roof) { return abs(roof.a - 0.9804) < 0.012; }

  /** Crowns sway by whole art pixels, gust by gust. Houses stand still. */
  vec4 roofsAt(vec2 still, vec2 world) {
    vec4 here = texture(uRoofs, still / uTextureSize);
    if (uAlive == 0.0) return here;
    float gust = texture(uNoise, (world - vec2(90.0, 34.0) * uTime) / 4096.0).r;
    float strength = (0.7 + 2.4 * smoothstep(0.45, 0.75, gust)) * (1.0 + uRain * 0.6) * uWind;
    vec2 wave = sin(uTime * vec2(2.1, 1.7) + world.yx / vec2(41.0, 53.0) + world / 97.0);
    vec2 push = floor(wave * strength * 0.75 + vec2(gust * 1.4, 0.0) + 0.5);
    if (push == vec2(0.0)) return here;
    vec4 there = texture(uRoofs, (still + push) / uTextureSize);
    if (leafy(here)) return there;
    return leafy(there) && here.a < 0.5 ? there : here;
  }

  /** Little waves, glints of the sun, and the colour of the sky. */
  vec3 water(vec3 colour, vec2 world, vec3 light) {
    float a = texture(uNoise, (world + vec2(13.0, 9.0) * uTime) / 1024.0).g;
    float b = texture(uNoise, (world.yx - vec2(11.0, 7.0) * uTime) / 1024.0).g;
    float ripple = abs(a - b);
    float crest = 1.0 - smoothstep(0.0, 0.055, ripple);
    float spark = texture(uNoise, (world + floor(uTime * 7.0) * vec2(37.0, 91.0)) / 256.0).b;
    colour *= 0.94 + 0.2 * a;
    colour += vec3(0.16, 0.2, 0.2) * crest * (0.35 + 0.65 * uSun);
    colour += vec3(1.0, 0.95, 0.8) * step(0.965, spark) * smoothstep(0.52, 0.66, a) * uSun;
    // Lamps draw broken lines onto it.
    return colour + light * crest * 0.35;
  }

  /** Rings where drops fall into puddles. */
  float drops(vec2 world) {
    vec2 cell = floor(world / 18.0);
    vec4 roll = texture(uNoise, (cell + 0.5) / 256.0);
    float age = fract(uTime * 1.3 + roll.b * 7.0);
    vec2 centre = 5.0 + 8.0 * texture(uNoise, (cell + 0.5 + floor(uTime * 1.3 + roll.b * 7.0) * vec2(3.0, 5.0)) / 256.0).bb;
    float away = abs(length(mod(world, 18.0) - vec2(centre.x, 18.0 - centre.y)) - age * 7.0);
    return (1.0 - smoothstep(0.5, 1.2, away)) * (1.0 - age);
  }

  /** Snow that lies, 0 to 1: at first in patches, and least of all on streets, where cars drive and salt lies. */
  float lying(vec2 world, float keeps) {
    float patch_ = texture(uNoise, world / 2048.0).g * 0.5 + texture(uNoise, world / 512.0).r * 0.3 + texture(uNoise, world / 256.0).b * 0.2;
    return smoothstep(0.0, 0.16, uCover * keeps - patch_);
  }

  vec3 snowy(vec3 colour, vec2 world, float amount) {
    vec3 snow = vec3(0.9, 0.93, 0.98) * (0.93 + 0.07 * texture(uNoise, world / 256.0).b);
    // What lies below shows through a little.
    return mix(colour, snow * (0.82 + 0.3 * grey(colour)), amount * 0.92);
  }

  /** Flakes of one layer, so many px apart, sinking and drifting in the wind. */
  float flakes(vec2 at, float size, float speed, float shift) {
    vec2 drift = at - vec2(uTime * (14.0 + 26.0 * uWind) + sin(uTime * 0.7 + shift) * 9.0, uTime * speed) + shift * 71.0;
    vec2 cell = floor(drift / size);
    vec4 roll = texture(uNoise, (cell + 0.5) / 256.0);
    vec2 away = abs(mod(drift, size) - 2.0 - roll.bg * (size - 5.0));
    return step(max(away.x, away.y), 0.6 + step(0.8, roll.b)) * step(roll.r, 0.25 + 0.5 * uSnow);
  }

  vec3 looked(vec3 c, vec2 still, vec2 moving, vec3 light) {
    vec2 middle = vShare - 0.5;
    float edge = dot(middle, middle);
    float g = grey(c);
    if (uLook == 1) {
      // Cinema: blue shadows, golden lights, grain, dark corners.
      c = mix(vec3(g), c, 1.12);
      c = mix(c * vec3(0.84, 0.99, 1.13), c * vec3(1.1, 1.01, 0.86), smoothstep(0.15, 0.7, g));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.45);
      c += (texture(uNoise, (still + floor(uTime * 12.0) * vec2(71.0, 29.0)) / 256.0).b - 0.5) * 0.045;
      return c * (1.0 - 1.1 * edge);
    }
    if (uLook == 2) {
      // Neon: shadows turn violet, lights turn cyan, lamps bleed pink.
      c = mix(vec3(g), c, 1.55);
      vec3 split = mix(vec3(0.36, 0.1, 0.72), vec3(0.2, 1.05, 1.1), smoothstep(0.05, 0.75, g));
      c = mix(c, c * split * 1.35 + split * 0.05, 0.42);
      c += light * vec3(0.34, 0.12, 0.42);
      return c * (1.0 - 0.9 * edge);
    }
    if (uLook == 3) {
      // Film noir: only red stays.
      float red = smoothstep(0.16, 0.34, c.r - max(c.g, c.b));
      float hard = smoothstep(0.06, 0.82, g);
      c = mix(vec3(hard), vec3(max(hard, c.r) * 1.05, hard * 0.16, hard * 0.14), red);
      c += (texture(uNoise, (still + floor(uTime * 16.0) * vec2(43.0, 87.0)) / 256.0).b - 0.5) * 0.09;
      return c * (1.0 - 1.5 * edge);
    }
    if (uLook == 4) {
      // Comic: few flat colours, dots in the shade, ink along the edges.
      vec3 own = plainly(still, moving);
      float line = max(length(own - plainly(still + vec2(1.0, 0.0), moving + vec2(1.0, 0.0))), length(own - plainly(still + vec2(0.0, 1.0), moving + vec2(0.0, 1.0))));
      c = mix(vec3(g), c, 1.35);
      float level = max(max(c.r, c.g), c.b);
      float flatly = (floor(level * 6.0) + 0.7) / 6.0;
      c *= flatly / max(level, 0.02);
      vec2 dots = mod(vec2(still.x + still.y, still.x - still.y) + vec2(uOrigin.x + uOrigin.y, uOrigin.x - uOrigin.y), 6.0) - 3.0;
      c *= 1.0 - 0.2 * (1.0 - smoothstep(1.2, 2.0, length(dots))) * (1.0 - smoothstep(0.2, 0.5, g));
      return mix(c, vec3(0.05, 0.04, 0.09), smoothstep(0.34, 0.6, line) * 0.85);
    }
    if (uLook == 5) {
      // Old tube: lines, coloured stripes, a slow bar that wanders through the picture.
      float row = mod(gl_FragCoord.y, 3.0);
      float column = mod(floor(gl_FragCoord.x), 3.0);
      c = mix(vec3(g), c, 1.2) * 1.18;
      c *= row < 1.0 ? 0.72 : 1.04;
      c *= vec3(column == 0.0 ? 1.12 : 0.93, column == 1.0 ? 1.12 : 0.93, column == 2.0 ? 1.12 : 0.93);
      c *= 1.0 + 0.05 * sin(vShare.y * 5.0 + uTime * 1.6);
      return c * smoothstep(0.52, 0.3, edge);
    }
    return c * (1.0 - (0.1 + 0.35 * uDark) * edge * uAlive);
  }

  void main() {
    vec2 still = crispTexel(uStill);
    vec2 moving = crispTexel(uMoving);
    // Art pixel in the world, counted from a corner far away.
    vec2 world = floor(still) + uOrigin;
    // At speed everything fixed smears along the way. Whole steps keep even the smear on the pixel grid.
    vec3 colour = vec3(0.0);
    vec4 roofs = vec4(0.0);
    float shade = 0.0;
    float material = 1.0;
    if (uBlur == vec2(0.0)) {
      vec4 ground = texture(uGround, still / uTextureSize);
      colour = ground.rgb;
      material = ground.a;
      roofs = roofsAt(still, world);
      shade = texture(uShade, still / uTextureSize).a;
    } else {
      for (int i = 0; i < LOOKS; i++) {
        vec2 at = still + floor(uBlur * (float(i) / float(LOOKS - 1) - 0.5) + 0.5);
        colour += texture(uGround, at / uTextureSize).rgb;
        roofs += texture(uRoofs, at / uTextureSize);
        shade += texture(uShade, at / uTextureSize).a;
      }
      colour /= float(LOOKS);
      roofs /= float(LOOKS);
      shade /= float(LOOKS);
      material = texture(uGround, still / uTextureSize).a;
    }
    roofs *= kept(still, world);
    // Lamps on the street in red, green and blue, those that reach the roofs in alpha.
    vec4 light = texture(uLight, (still + uLightPlace.xy) * uLightPlace.zw) * 2.0;
    bool isWater = material < 0.91;
    float hard = isWater || material > 0.965 ? 0.0 : 1.0;

    float cloud = 0.0;
    if (uAlive > 0.0) {
      if (uSun > 0.0) {
        vec2 drift = world - vec2(46.0, 21.0) * uTime;
        // With half of the sky open, sun and shade take turns; without a cloud nothing passes by.
        float open = 0.72 - 0.5 * uCloud;
        cloud = smoothstep(open, open + 0.19, texture(uNoise, drift / 32768.0).r * 0.88 + texture(uNoise, drift / 8192.0).r * 0.12) * uSun * smoothstep(0.0, 0.2, uCloud);
      }
      if (isWater) colour = water(colour, world, light.rgb);
      colour *= 1.0 - uWet * (0.1 + 0.2 * hard);
    }
    if (uCover > 0.0 && !isWater) colour = snowy(colour, world, lying(world, mix(1.0, 0.42, hard)));
    float gloss = 0.0;
    if (uWet > 0.0 && hard > 0.0) {
      // Puddles gather in hollows. They show the sky by day and the lamps by night.
      float hollow = texture(uNoise, world / 2048.0).g * 0.6 + texture(uNoise, world / 512.0).r * 0.4;
      gloss = smoothstep(0.6, 0.625, hollow) * uWet;
      float ring = uRain > 0.0 ? drops(world) * uRain : 0.0;
      vec3 mirrored = uGroundTone * vec3(0.56, 0.62, 0.7);
      colour = mix(colour, mirrored, gloss * 0.34) + mirrored * ring * (0.12 + 0.4 * gloss);
    }

    vec4 actors = texture(uActors, moving / uTextureSize);
    colour = actors.rgb + colour * (1.0 - actors.a);
    vec3 lit = uGroundTone * (1.0 - shade * uShadeStrength) * (1.0 - 0.2 * cloud);
    float grain = texture(uNoise, world / 256.0).b;
    // A puddle sends light away like a mirror: darker than the street, but for glints.
    gloss *= 1.0 - actors.a;
    float glint = pow(grain, 9.0) * 1.1 + 0.05;
    colour = colour * (lit + light.rgb * (1.0 - 0.62 * gloss)) + light.rgb * (0.045 + gloss * glint + uMist * 0.1 + uRain * 0.04);
    // Street lamps reach the leaves, but only skylights reach the roofs of houses.
    float high = leafy(roofs) ? light.a : smoothstep(0.55, 0.9, light.a);
    if (uCover > 0.0 && roofs.a > 0.0) roofs.rgb = snowy(roofs.rgb / roofs.a, world, lying(world, leafy(roofs) ? 0.5 : 1.0)) * roofs.a;
    vec3 above = roofs.rgb * (uRoofTone * (1.0 - 0.2 * cloud) + high * vec3(1.0, 0.82, 0.58));
    colour = above + colour * (1.0 - roofs.a);

    if (uAlive > 0.0 && uMist > 0.0) {
      vec2 drift = world + vec2(17.0, -8.0) * uTime;
      float veil = texture(uNoise, drift / 4096.0).r * 0.6 + texture(uNoise, drift.yx / 1024.0).r * 0.4;
      colour = mix(colour, uRoofTone * vec3(0.8, 0.84, 0.9) + light.rgb * 0.22, uMist * smoothstep(0.3, 0.75, veil) * 0.62);
    }
    if (uAlive > 0.0 && uRain > 0.0) {
      // Drops fall past the eye, a new pattern twenty times a second.
      vec2 at = floor(moving) + vec2(floor(moving.y * 0.25), 0.0);
      float beat = floor(uTime * 20.0);
      float strip = texture(uNoise, (vec2(floor(at.x / 2.0) * 3.0, floor((at.y + beat * 23.0) / 11.0) * 7.0) + beat * vec2(19.0, 0.0) + 0.5) / 256.0).b;
      colour += (uRoofTone * 0.3 + light.rgb * 0.16 + 0.025) * step(0.985, strip) * step(0.5, fract(at.x / 2.0) + 0.1) * uRain;
    }

    if (uAlive > 0.0 && uSnow > 0.0) {
      vec2 at = floor(moving);
      float falling = max(flakes(at, 23.0, 46.0, 1.0), max(flakes(at, 31.0, 62.0, 2.0), flakes(at, 41.0, 84.0, 3.0)));
      colour = mix(colour, uRoofTone * 0.96 + light.rgb * 0.3, falling * 0.8);
    }

    vec4 sky = texture(uSky, moving / uTextureSize);
    colour = sky.rgb * mix(1.0, 0.55, uDark) + colour * (1.0 - sky.a);
    colour = looked(colour, still, moving, light.rgb);
    finalColor = vec4(colour, 1.0);
  }
`;
