# Image generation baseline

## Start prompt (first message of a new chat, one line)
Generate an image. Low-resolution 16-bit video game sprites, NOT an illustration. Each sprite is drawn on a tiny 64x64 pixel canvas and enlarged 8x with nearest neighbour: big clearly visible square pixel blocks, hard edges, maximum 12 flat colours, no gradients, no noise, no dirt or stains, 1 block dark outline, light from the top left. View: architectural roof plan seen exactly from above. Outlines are straight lines at right angles, never slanted. No walls, no doors, no windows in walls, no eaves shadow strip. White background, wide gaps, no text. DESIGN RULE: every object on a roof has a purpose and a logical place. Draw ONLY the objects listed for each roof, in exactly the listed number. Everything not listed stays plain clean roof. A chimney is one small square seen from above, sitting directly on the ridge line. SUBJECT: 6 roofs in a 3x2 grid. <list>

## Follow-up prompt (same chat)
Generate an image. Exactly the same style, pixel block size, plan view and DESIGN RULE as the previous images: only the listed objects, in the listed number, everything else plain clean roof, straight outlines, no walls. SUBJECT: 6 roofs in a 3x2 grid. <list>

## Writing the list
- One numbered entry per roof: shape, material, colour, then every object with count and position.
- Say "no objects" when the roof is plain. An unspecified roof gets random clutter.
- Six roofs per image at most.

## Reject a roof if
1. A wall, door or side face is visible.
2. It carries an object that was not listed, or a wrong count.
3. A house has more than one chimney without a reason (terraced houses: one per party wall).
4. Vents, boxes or pipes are scattered, repeated, or lead nowhere.
5. Ridges do not meet, or wings do not line up.
6. The outline is slanted or touches its neighbour.
