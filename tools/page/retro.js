      // The second set of controls, drawn in the pixels of the HUD: a steering wheel with a wooden rim and drilled spokes, two pedals with rubber ribs and the lever of a handbrake.
      // Little more than lines, so that the road stays in sight behind them.
      const retro = (() => {
        const LINE = [255, 240, 205, 245], FAINT = [255, 240, 205, 120], EDGE = [16, 14, 18, 120], RUBBER = [16, 14, 18, 150], INK = [16, 14, 18, 235], GROOVE = [16, 14, 18, 110];
        const LIT = [255, 210, 62, 190], METAL = [205, 212, 220, 62], HUB = [60, 62, 70, 170], RIVET = [255, 226, 170, 230], YELLOW = [255, 210, 62, 235], RED = [225, 78, 52, 235];
        const WOOD = [165, 235].map((cover) => [[196, 122, 62, cover], [150, 86, 41, cover], [98, 52, 26, cover]]);
        // Five rows of five pixels.
        const LETTERS = { A: '0e111f1111', B: '1e111e111e', D: '1e1111111e', E: '1f101e101f', F: '1f101e1010', G: '0f1013110f', I: '0e0404040e', K: '1112141a11', M: '111b151111', N: '1119151311', P: '1e111e1010', R: '1e111e1211', S: '0f100e011e', T: '1f04040404', U: '111111110e' };

        /** Fills `box` with a picture, `size` pixels of the screen per pixel. `shade` puts the colours of a place over each other, the lowest first. */
        const fill = (box, size, shade) => {
          let canvas = box.querySelector('canvas');
          if (!canvas) box.append(canvas = document.createElement('canvas'));
          const w = Math.max(8, Math.floor(box.offsetWidth / size)), h = Math.max(8, Math.floor(box.offsetHeight / size));
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          canvas.style.width = `${w * size}px`;
          canvas.style.height = `${h * size}px`;
          const context = canvas.getContext('2d'), picture = context.createImageData(w, h), { data } = picture;
          let red = 0, green = 0, blue = 0, cover = 0;
          const put = (colour) => {
            if (!colour) return;
            const over = colour[3] / 255, under = cover * (1 - over);
            cover = over + under;
            red = (colour[0] * over + red * under) / cover;
            green = (colour[1] * over + green * under) / cover;
            blue = (colour[2] * over + blue * under) / cover;
          };
          const paint = shade(w, h, put);
          for (let y = 0, at = 0; y < h; y++) for (let x = 0; x < w; x++, at += 4) {
            cover = 0;
            paint(x, y);
            if (cover > 0) { data[at] = red; data[at + 1] = green; data[at + 2] = blue; data[at + 3] = cover * 255; }
          }
          context.putImageData(picture, 0, 0);
        };
        /** What lies at a distance to an outline, which is negative inside: the inside, the line, a dark edge around it. */
        const drawn = (far, inside) => (far < -0.5 ? inside : far < 0.5 ? LINE : far < 1.5 ? EDGE : null);
        const roundBox = (x, y, left, top, right, bottom, radius) => {
          const dx = Math.abs(x - (left + right) / 2) - (right - left) / 2 + radius, dy = Math.abs(y - (top + bottom) / 2) - (bottom - top) / 2 + radius;
          return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
        };
        const wide = (text, big = 1) => (text.length * 6 - 1) * big;
        const isWord = (text, x, y, left, top, big = 1) => {
          const column = Math.floor((x - left) / big), row = Math.floor((y - top) / big), letter = LETTERS[text[Math.floor(column / 6)]];
          return row >= 0 && row < 5 && column >= 0 && column % 6 < 5 && letter !== undefined && ((parseInt(letter.slice(row * 2, row * 2 + 2), 16) >> (4 - (column % 6))) & 1) === 1;
        };

        const wheel = (turn, isHeld) => (w, h, put) => {
          const cx = (w - 1) / 2, cy = (h - 1) / 2, R = Math.min(w, h) / 2 - 1.5, cos = Math.cos(turn), sin = Math.sin(turn), wood = WOOD[isHeld ? 1 : 0], badge = Math.max(2, Math.round(0.055 * R));
          return (px, py) => {
            const x = px - cx, y = py - cy, r = Math.hypot(x, y);
            if (r > R + 1.6) return;
            // Turned back, spokes point to the right, to the left and down.
            const u = x * cos + y * sin, v = y * cos - x * sin, inner = 0.85 * R;
            if (r < inner + 1) {
              const isLow = v > Math.abs(u), along = isLow ? v : Math.abs(u), across = Math.abs(isLow ? u : v), share = Math.min(Math.max((along / R - 0.2) / 0.65, 0), 1);
              const plate = across - (0.098 + 0.06 * (2 * share - 1) ** 2) * R;
              if (plate < 1.5) {
                const hole = Math.min(Math.hypot(along - 0.36 * R, across) - 0.062 * R, Math.hypot(along - 0.53 * R, across) - 0.054 * R, Math.hypot(along - 0.69 * R, across) - 0.046 * R);
                put(drawn(Math.max(plate, -along, -hole), METAL));
              }
              if (r < 0.26 * R + 1.5) {
                put(drawn(r - 0.26 * R, HUB));
                const part = ((Math.atan2(v, u) / Math.PI) * 3 + 6.5) % 1;
                if (Math.hypot(r - 0.215 * R, (part - 0.5) * 0.225 * R) < 0.8) put(LINE);
                if (r < 0.17 * R + 0.5) put(drawn(r - 0.17 * R, RUBBER));
                // A chequered badge.
                const column = Math.floor(u / badge), row = Math.floor(v / badge);
                if (column >= -1 && column < 1 && row >= -1 && row < 1) put((column + row) % 2 === 0 ? YELLOW : RED);
              }
            }
            if (r < inner - 2.5) return;
            // The rim has notches for the fingers inside and rivets on its middle. The light comes from the upper left and stays there while it turns.
            const round = Math.atan2(v, u), notched = inner - Math.max(0, Math.cos(round * 24)) * 0.9, half = (R - notched) / 2, side = (r - notched - half) / half;
            const light = (-side * (x + y) * 0.75) / r, far = Math.max(r - R, notched - r);
            put(drawn(far, wood[light > 0.38 ? 0 : light < -0.38 ? 2 : 1]));
            if (far < -1 && Math.abs(side) * half < 0.95 && Math.abs((((round / Math.PI) * 9 + 18.5) % 1) - 0.5) * 0.349 * r < 0.8) put(RIVET);
          };
        };

        /** A rubber plate with ribs and its name. `lean` pixels are missing at every side of the edge that a foot has pushed away. */
        const pad = (x, y, w, name, isDown, far, middle, put) => {
          put(drawn(far, isDown ? LIT : RUBBER));
          if ((far > -3.5 && far < -2.5) || (far < -4 && (y - middle + 100) % 5 === 0 && Math.abs(y - middle) > 5)) put(isDown ? GROOVE : FAINT);
          if (isWord(name, x, y, Math.round((w - wide(name)) / 2), middle - 2)) put(isDown ? INK : LINE);
        };
        /** Hangs from its arm. The foot pushes its lower edge away. */
        const brake = (isDown) => (w, h, put) => {
          const top = isDown ? 17 : 15, bottom = h - (isDown ? 9 : 3), middle = Math.round((top + bottom) / 2);
          return (x, y) => {
            const lean = isDown ? (2 * (y - top)) / (bottom - top) : 0, far = roundBox(x, y, 3 + lean, top, w - 4 - lean, bottom, 5);
            if (far > 0.5 && y < top) put(drawn(Math.abs(x - (w - 1) / 2) - 4, METAL));
            pad(x, y, w, 'BRAKE', isDown, far, middle, put);
          };
        };
        /** Stands on its hinge at the floor. The foot pushes its upper edge away. */
        const gas = (isDown) => (w, h, put) => {
          const top = isDown ? 11 : 2, bottom = h - 9, middle = Math.round((top + bottom) / 2);
          return (x, y) => {
            const lean = isDown ? (3 * (bottom - y)) / (bottom - top) : 0;
            put(drawn(roundBox(x, y, 5, bottom - 1, w - 6, h - 3, 3), METAL));
            pad(x, y, w, 'GAS', isDown, roundBox(x, y, 9 + lean, top, w - 10 - lean, bottom, 4), middle, put);
          };
        };
        /** The lever of the handbrake comes out of its boot and rises when it is pulled. */
        const drift = (isDown) => (w, h, put) => {
          const px = w - 10, py = h - 8, angle = isDown ? 0.62 : 0.3, cos = Math.cos(angle), sin = Math.sin(angle), long = w - 17;
          return (x, y) => {
            const along = -(x - px) * cos - (y - py) * sin, across = (x - px) * sin - (y - py) * cos, grip = roundBox(along, across, long * 0.42, -4.5, long, 4.5, 4);
            put(drawn(Math.max(Math.abs(across) - 2, Math.abs(along - long / 4) - long / 4), METAL));
            put(drawn(roundBox(along, across, long - 1, -2, long + (isDown ? 2 : 4), 2, 1.5), LIT));
            put(drawn(grip, isDown ? LIT : RUBBER));
            if (grip < -2 && Math.round(along) % 4 === 0 && along < long - 4) put(isDown ? GROOVE : FAINT);
            put(drawn(roundBox(x, y, px - 9, py - 3, px + 8, h - 3, 3), INK));
            if (roundBox(x, y, 0, h - 9, wide('DRIFT') + 3, h - 1, 2) < 0) put(RUBBER);
            if (isWord('DRIFT', x, y, 2, h - 7)) put(LINE);
          };
        };
        const plate = (name) => (isDown) => (w, h, put) => (x, y) => {
          const far = roundBox(x, y, 1.5, 1.5, w - 2.5, h - 2.5, 5);
          put(drawn(far, isDown ? LIT : RUBBER));
          if (isWord(name, x, y, Math.round((w - wide(name, 2)) / 2), Math.round((h - 10) / 2), 2)) put(isDown ? INK : LINE);
        };
        return { fill, wheel, shapes: { brake, gas, drift, pause: plate('MENU'), map: plate('MAP') } };
      })();
