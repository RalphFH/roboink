# RoboInk

[**在线展厅**](https://ralphfh.github.io/roboink/) · [下载离线版](https://github.com/RalphFH/roboink/releases/tag/v0.5.0)

黑底白线的交互机器人展厅。七个场景都在浏览器里实时运行 MuJoCo，可以拖动物体、施加外力、观察策略响应，也可以离线打开或嵌入网页。

[快速开始](#快速开始) · [嵌入项目网页](#嵌入项目网页) · [换成你的任务](#换成你的任务) · [English](README.md)

![在书桌上放咖啡杯](public/previews/serve.webp)

## 七个场景，六种构型

默认 **Ink** 用黑底白线突出关节、接触和目标，选择 **Solid** 可查看实体配色和光照。用首页箭头切换主推项目，或悬停播放每张卡片的仿真预览。点动作按钮进入可交互的实时仿真。

| 场景 | 操作 | 控制方式 |
| --- | --- | --- |
| 人形 · Crosswind [`#stride`](https://ralphfh.github.io/roboink/#stride) | 点 **Push torso**，或拖动躯干，观察侧推后的落脚位置 | Unitree G1，29 个关节目标，50 Hz |
| 四足 · First touch [`#strike`](https://ralphfh.github.io/roboink/#strike) | 点 **Deflect ball** 或拖动足球 | 根据球的位置计算期望速度，Go1 行走策略驱动 12 个关节 |
| 四足 · Ridge run [`#ridge`](https://ralphfh.github.io/roboink/#ridge) | 点 **Side gust**，观察两色足迹，也可以点击地面更改目标 | Go1 行走策略只用本体状态和速度指令，不读取台阶高度 |
| 灵巧手 · Quarter turn [`#hand`](https://ralphfh.github.io/roboink/#hand) | 在转动中点 **Nudge cube** 或拉动方块 | Shadow Hand 用 20 个执行器驱动 24 个关节，按方块姿态调整轨迹，验证拇指、中指和无名指接触 |

[Go1 和 G1 的模型、预训练策略和验证方法](tools/vendor/playground/README.md)来自 MuJoCo Playground 和 MuJoCo Menagerie。两个行走策略都在浏览器里实际推理。橙色箭头标记外力方向，足迹记录取样时的接触位置。模型主要模拟足底与地面接触，倾斜过大时结束该轮。

### 带固定控制器对照的三个任务

两张桌上使用同款 [UR5e 机械臂](tools/vendor/ur5e/README.md)和 [Franka Panda Hand 平行二指夹爪](tools/vendor/panda/README.md)。两者的关节、执行器和网格来自 MuJoCo Menagerie。杯子和试管架都是自由刚体，靠手指接触摩擦提起，受力过大可能掉落。这套装配只在仿真中验证过。

| 场景 | 操作 | MLP 负责什么 | 对照 |
| --- | --- | --- | --- |
| 书桌咖啡 · 单臂 [`#coffee`](https://ralphfh.github.io/roboink/#coffee) | 点 **Slide coaster**，或在杯子抬起后拖动绿色杯垫 | 4 → 32 → 2，50 Hz。根据水平位置误差和杯速调整 XY 速度 | Fixed target 仍向原位置放杯 |
| 实验台 · 双臂 [`#lab`](https://ralphfh.github.io/roboink/#lab) | 点 **Press rack**，或在搬运时下拉试管架 | 3 → 32 → 1，100 Hz。根据两侧滑移和平均滑移速度调整两只夹爪的目标开度 | Fixed grip 把目标开度保持在 28 mm |
| 龙门吊车 [`#crane`](https://ralphfh.github.io/roboink/#crane) | 点 **Push load**，拖动吊箱，或点地板换目标 | 8 → 40 → 2，50 Hz。由位置误差、摆角和速度输出两轴驱动力 | Path PD 跟踪 4.6 秒的摆线轨迹 |

封面使用仿真生成的循环预览。点击干扰按钮会在卡片里启动实时仿真。点 **Retry with…** 后从同一初态重新运行，在同一时刻施加相同的预设干扰。实线显示本轮，虚线保留上一轮切换前的记录。再次手动施扰会清除对照线。曲线显示前 4 秒的响应，每 20 毫秒取一次峰值，物理步长为 2 毫秒。

点 **Open demo** 可在同一物理状态下切换控制器、慢放、旋转镜头或录制轨迹。**Inspect policy** 读取实际推理中的归一化观测和换算后的指令。回放仅还原姿态和可选目标，关闭实时推理和物体交互。

## 快速开始

使用 Node.js 22.12 或更高版本和支持 WebGL 2 的浏览器。

```sh
npm ci
npm run dev
```

打开终端显示的地址。运行 `npm run standalone` 生成静态站点 `dist/` 和离线文件 `portable/RoboInk.html`。可双击离线文件，或用 `npm run preview` 预览静态站点。策略推理在浏览器本地完成。

## 嵌入项目网页

将 `dist/` 部署到静态目录，用实际路径替换下方的 `/roboink/`。

```html
<iframe src="/roboink/?embed=1&amp;task=coffee" title="书桌咖啡" allowfullscreen
  loading="lazy" style="width:100%;aspect-ratio:1.56;min-height:320px;border:0;border-radius:16px"></iframe>
```

`task` 可选 `coffee`、`lab`、`stride`、`strike`、`ridge`、`hand`、`crane`。加 `paused=1` 暂停起播，或用 `view=solid`、`view=regions` 切换画风。生产构建从 public 中只复制配置列出的任务资源、图标和许可文件。**收到构建文件的人可以读取内含的权重和轨迹**。如果只展示回放，请移除配置中的权重、实时控制和不需要分发的任务。

## 换成你的任务

在 [src/project.js](src/project.js) 里给 `tasks` 追加一个对象即可。多任务默认进入展厅，直接导出单个配置则打开场景。每个条目包含唯一的 `id`、`title`、`xml`、`camera` 和至少一个 `live` 或 `recording`。用 `configuration` 指定一种构型，`methods` 数组列出方法，`prompt` 提示观众如何操作。可选的 `pin` 是从 1 起的展示顺序，值小的排在前面。首项在当前筛选结果中放大。侧栏按构型归组，不受置顶顺序影响。给 `trial` 配置按钮和干预逻辑即可在卡片内运行，参考 [common.js](src/cells/common.js)。模型许可文件放在 `public/licenses/`，将相对 public 的路径写进 `notices`。

开发时打开 `/tools/preview.html?task=coffee`，将 coffee 换成新 ID，用 `coverTime` 和 `coverCamera` 选取封面。点 **Save WebP cover** 保存到 public，将相对路径写进 `cover`，可选的 `motion` 给排在首位的卡片提供短循环。接入小策略时，配置 `weights` 和 `policyInfo`，参考吊车的输入顺序、频率和动作换算。使用 `compileMLP(ctx.weights)` 能让面板读取同一次推理。

### 1. 回放已有轨迹

把 MJCF 和依赖放在 `public/local/`，用相同关节顺序记录均匀采样的 `data.qpos.copy()`。工具需要 Python 3 和 NumPy，输入形状为 `[frames, model.nq]`，四元数顺序为 wxyz。

```sh
python3 tools/export_rollout.py poses.npy public/local/run.json --fps 50
# 或使用含 qpos 和标量 fps 的 NPZ
python3 tools/export_rollout.py rollout.npz public/local/run.json
```

把 `src/project.js` 整个替换为以下配置，并按模型调整坐标和尺寸。没有依赖的 MJCF 省略 assets。XML、轨迹和权重相对于 public，assets 中的文件名相对于主 XML 所在目录。

```js
export const project = {
  id: 'my-robot', title: 'My rollout',
  xml: 'local/scene.xml',
  assets: ['meshes/link.stl', 'gripper.xml'],
  recording: 'local/run.json',
  camera: { eye: [.6,-1.7,1.1], focus: [0,0,.3], width: 1.6, height: 1.4 },
  lineWidth: 2.2,
  style({ body, rgba }) {
    return { ink: body === 'object' ? '#ffce32' : '#101317', solid: rgba.slice(0,3) }
  },
}
```

JSON 格式为 `{"fps":50,"qpos":[[0.1,0.2],[0.2,0.3]]}`，此例适用于 nq=2。回放通过 MuJoCo 的关节空间插值和正向计算更新画面，支持 free joint 和 ball joint。它不会响应物理扰动，也不还原独立的 mocap 位姿、执行器历史或真实接触力。采样率用录制频率，例子中每 10 个 2 ms 物理步保存一次，即 50 Hz。

### 2. 实时控制或接入 MLP

在上面的配置中去掉 recording，设置 `live: createMyController`。工厂接收 `{mj, model, data, weights}`，返回已初始化的 `{reset(), step()}`，每次 step 恰好推进一个物理步。完整实例见 [crane.js](src/cells/crane.js)。可同时配置 recording 和 live，进入页面先播放轨迹，点 Live 重置并运行控制器。

小型全连接网络可以使用 [policy.js](src/policy.js)。设置 `weights: 'local/actor.json'`，再在配置文件加入下方函数。示例假定训练时观测恰好为 qpos 与 qvel 拼接，输出直接对应执行器控制量。按训练时的真实顺序、历史帧、参考系、动作缩放、限幅及低层控制器改写对应函数。

```js
import { compileMLP, createPolicyController } from './policy.js'

function createMyController(ctx) {
  return createPolicyController(ctx, {
    decimation: 10, // 2 ms 物理步，每 10 步推理一次，即 50 Hz
    observe: ({data}) => [...data.qpos, ...data.qvel],
    predict: compileMLP(ctx.weights),
    actuate({model, data}, action) {
      if (action.length !== model.nu) throw Error('Check the actuator mapping')
      data.ctrl.set(action)
    },
  })
}
```

权重为 `{"layers":[{"weight":[[1,0]],"bias":[0],"activation":"linear"}]}` 这样的 JSON。每层权重按 PyTorch 的 [out, in] 顺序，支持 linear、relu、elu、tanh。在顶层可加 mean 和 std 数组，推理前执行 (x − mean) / std，std 需含训练所用的稳定项。每个物理步都调用 actuate，非推理步保持前一次动作。回调同步执行。在接入自己的模型时，先用固定观测对照训练端与浏览器的输出。

需要像吊车示例那样拖动时，再提供 `interaction` 配置和控制器的 `dragOrigin()`、`goal`、`setGoal(x,y)`、`grab(x,y)`、`release()`。默认交互在水平桌面上工作，`plane: 'xz'` 则在竖直平面拖动。三维自由拖拽需要修改 [viewer.js](src/viewer.js) 中的拾取平面和施力方式。

### 3. 控制线稿

[ink.js](src/ink.js) 用 WebGL 2 同时输出颜色和区域编号，比较八个方向的邻居后对轮廓柔化。默认同一个 body 的几何体共享编号，世界坐标系里的静态几何体各自独立。用 IDs 检查哪些轮廓会出现。

- `style({name, body, bodyId, index, group, rgba})` 按 geom 设置外观。相同的 `region` 值会合并区域。用 `hidden: true` 隐藏碰撞代理，`stroke` 控制描边亮度，`ink` 与 `solid` 可用十六进制颜色或 0–1 RGB 数组。
- 可用 `profile` 给出半径和高度组成的点列，生成碗壁这样的旋转曲面。支持 box、sphere、capsule、cylinder、ellipsoid、plane 和三角网格。渲染器使用纯色和正交投影，不显示纹理、透明混合、柔性体、肌腱、地形或 SDF。相机 Z 轴朝上，空间单位为米。样例的点阵和目标圈假定桌面位于 z=0。

## 训练与验证

咖啡、试管架与吊车的三个小网络在 CPU 上使用合成状态和监督学习拟合反馈控制律。[训练脚本](tools/train_cells.py) 给出了教师、归一化尺度和随机种子。输入直接来自仿真状态。单臂和双臂共用逆运动学代码，抓取和释放按阶段执行，双臂的搬运路径预先给定。杯中没有模拟液体，试管固定在架上，吊车使用定长刚性悬挂。

```sh
# 可选，在仓库根目录使用 Python 3.12 重新生成模型和权重
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install numpy==2.5.5 scipy==1.18.1
python3 tools/build_cells.py
OPENBLAS_NUM_THREADS=1 npm run train

# 已有权重可直接用 Node.js 复测
npm test
npm run eval:cells
npm run eval:walk
```

[对照评估](tools/eval_cells.mjs) 为每个场景均匀选取 20 个干扰时刻，固定物体和干扰幅度，在仿真第 6 秒判定，期间不重试。无干扰时所有控制器都通过。施加干扰后三个 MLP 各通过 20/20，固定落点、28 mm 固定开度和 Path PD 各通过 0/20。咖啡落点平均误差为 0.87 mm。持续发出完全闭合指令也通过了 20/20，平均滑移峰值为 2.01 mm，低于 MLP 的 6.99 mm。开度指令与实际指间距离有区别。测试只覆盖干扰时刻的变化。

[行走策略评估](tools/eval_walk.mjs)也为每个任务测了 20 个干扰时刻。G1 侧推到达目标 16/20，Go1 过台阶和射门各 20/20。详情和简化条件见[模型说明](tools/vendor/playground/README.md)。

早期的桌面任务、纸箱、插装和简化四足模型留作回归测试。旧版 PPO 训练工具见[旧版 PPO 指南](tools/rl/README.md)。

## 来源

Shadow Hand E3M5 模型及网格由 Shadow Robot Company 提供，取自 [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/shadow_hand)，采用 [Apache 2.0](public/licenses/shadow.txt) 许可。RoboInk 调整了积分设置，并增加了自由方块和面标记。

交互形式受 [Sydekick Robotics 的任务展示](https://sydekickrobotics.com/blog/training-robots-for-the-factory-floor)启发。控制器、渲染和训练代码均独立实现，项目未使用 Sydekick 的素材或权重。运行时使用 [MuJoCo WASM](https://github.com/google-deepmind/mujoco/tree/main/wasm) 和 [Three.js](https://threejs.org/)，相应许可见 [public/licenses](public/licenses)。
