# UR5e source and reproduction

The arm comes from [MuJoCo Menagerie, universal_robots_ur5e](https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/universal_robots_ur5e). The [upstream description](https://github.com/google-deepmind/mujoco_menagerie/blob/c78175e250ba36b0c131b8886bdce64eb77bb22a/universal_robots_ur5e/README.md) explains the conversion from the URDF. The [license](../../../public/licenses/ur5e.txt) is included in both distribution formats.

This folder preserves the upstream MJCF and SHA-256 hashes for its 20 OBJ files. The browser uses binary MuJoCo meshes with the same ordered triangles. The packer merges identical float32 positions, omits material file references and shading normals, and compresses the output. Materials come from the MJCF. Three.js computes normals. Both arms share one set of mesh files.

To verify against a local checkout of the pinned revision, run these commands at the RoboInk root. Set `MENAGERIE` to the checkout directory.

```sh
git -C "$MENAGERIE" rev-parse HEAD
python3 tools/vendor/ur5e/pack.py "$MENAGERIE/universal_robots_ur5e" --verify
python3 tools/build_cells.py
npm test
npm run eval:cells
```

The expected revision is `c78175e250ba36b0c131b8886bdce64eb77bb22a`. Omit `--verify` to regenerate the compressed meshes. The generator needs no network access or checkout once the packed assets are in place.

[Scene assembly](../../build_cells.py) copies the UR5e defaults, assets, body hierarchy and actuators from the source XML. It namespaces the entities, assigns a separate collision bit for the workcell, places each base and adds a rigid accessory at the existing wrist flange. The UR5e's original home keyframe is unused. Both tasks initialize via IK. The gallery mounts the [Panda Hand](../panda/README.md). The probe and carton pads only appear in archived tests.

The [controller](../../../src/cells/ur5e.js) uses a vertical IK branch and bias compensation. The [Panda Hand adapter](../../../src/cells/panda.js) sets a 102.9 mm grasp offset. The 170 mm default is for the archived scenes. The upstream actuator torque limits remain 150 and 28 N·m. The assembly has only been tested in simulation.

[Regression tests](../../../test/cells.test.js) compile the source MJCF with the same mesh data and compare each assembled arm to that reference, including link frame transforms, inertias, visual and collision geometry, joint axes, actuator gains and limits.
