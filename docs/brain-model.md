# Brain model

The brain is the app's built-in model (`builtin:brain`). `public/models/brain.glb` is generated from the [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy)
atlas and committed to the repository. Rebuilding it is only needed to change the model itself.

## Contents

The model contains named nodes that `src/brain/regions.ts` refers to:

| Kind             | Nodes                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| Glass shell      | `cortex_l`, `cortex_r`, `cerebellum`, `brainstem`                                          |
| Cortical patches | `dlpfc_*`, `ofc_*`, `acc_*`, `insula_*`: cut from the cortex surface, hidden until focused |
| Deep structures  | `amygdala_*`, `hippocampus_*`, `caudate_*`, `putamen_*`, `pallidum_*`, `thalamus_*`        |
| Other            | `corpus_callosum`                                                                          |

Slides name the brain's **parts** by the ids in `REGIONS` (`amygdala`, `insula`, `dlpfc` and so on), each of which
lights both hemispheres' nodes, and its one **path**, `cstc`, by the id in `CIRCUITS`.

`_l` and `_r` are the left and right hemispheres. Vertex colours carry baked sulcal-depth shading. Coordinates:
1 unit = 5 cm, origin at the centre of the brain, +Y up, +Z anterior, +X patient left.

## Build pipeline

Requirements: [uv](https://docs.astral.sh/uv/) and the Z-Anatomy `Startup.blend`, which is not stored in the
repository.

```bash
# 1. Extract the brain from the full-body atlas
uv run --no-project --python 3.13 --with bpy \
  python -I tools/extract_brain.py Startup.blend brain_only.blend

# 2. Build the web model: solid cortex shells, cortical patches, rebuilt deep structures, shading
uv run --no-project --python 3.13 --with bpy --with numpy --with scipy --with trimesh \
  --with scikit-image python -I tools/build_brain.py brain_only.blend brain_raw.glb

# 3. Compress with meshopt
npx gltf-transform meshopt brain_raw.glb public/models/brain.glb --level medium
```

`build_brain.py` fills each hemisphere as a solid and extracts one sealed outer surface, because the atlas cortex is
about 70 thin, overlapping sheets. The right hemisphere is a mirror of the left.

## Manual repair

On 2026-11-30 the committed model's temporal poles were repaired after the build. The atlas is crumpled there,
which left small holes, dents and a hidden cavity. The affected patches of the left cortex were cut out and
refilled with smooth, evenly triangulated surface, and the result was mirrored to the right hemisphere. The other
nodes were not changed.

That repair left the refilled patch on each temporal pole smooth, with none of the folds of the cortex around it.
On 2026-12-01 `tools/fold_temporal_pole.mjs` sculpted gyri and sulci back into it:

```sh
node tools/fold_temporal_pole.mjs [in.glb] [out.glb]   # both default to public/models/brain.glb
```

It finds the smooth patch on the left cortex (vertices that sit almost exactly on a smoothed copy of the
surface), folds it along the temporal lobe's length with ridges, a few side branches and some noise, and fades
the folds out toward the patch's edge so they meet the real ones without a seam. It recolours the patch's
baked crown and crease shading (`COLOR_0`) to match its new shape, then mirrors it to the right cortex. Running it
on the same input always gives the same file. Nothing outside the two patches changes.

A fresh build from the steps above brings those defects back, so repeat the repair, then the fold, after any
rebuild.

## Licence

The model is derived from Z-Anatomy and BodyParts3D under CC BY-SA 4.0. See
[`public/models/LICENSE.md`](../public/models/LICENSE.md).
