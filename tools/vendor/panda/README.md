# Franka Panda Hand

The original [hand.xml and meshes](https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/franka_emika_panda) are from MuJoCo Menagerie at revision `c78175e250ba36b0c131b8886bdce64eb77bb22a`. Both builds include the [Apache 2.0 license](../../../public/licenses/panda.txt). The mesh files in [public/cells/panda/assets](../../../public/cells/panda/assets) are gzip copies of the originals.

[Scene assembly](../../build_cells.py) mounts the hand at the UR5e attachment site with a quarter turn about the tool axis. It adds a grasp site 102.9 mm from the hand frame, namespaces names and references, and assigns collision masks. Each hand keeps its two slide joints, coupled tendon, joint equality and actuator. The [adapter](../../../src/cells/panda.js) maps a total requested jaw opening of 0–80 mm to controls of 0–255. The two fingers contact the load directly. This is a simulation mounting only.

Run `python3 tools/vendor/panda/verify.py` to compare the XML, license and eight decompressed meshes against [the recorded hashes](SHA256SUMS). Run `npm test` to check the assembled hand and its interaction with both objects.
