# RoboInk

**为论文主页和现场报告制作可交互的 3D 机器人演示。** 导入 MuJoCo 场景或已有轨迹，观众就能旋转视角、慢放和回看动作。接入实时控制器后，还能拖动物体，观察机器人如何应对扰动。

[打开在线演示](https://ralphfh.github.io/roboink/) · [嵌入项目网页](#嵌入项目网页) · [下载离线版](https://github.com/RalphFH/roboink/releases/tag/v0.4.0) · [English](README.md)

[![双臂三球杂耍、手内转方块和四足背臂稳杆的仿真动图](docs/showcase.webp)](https://ralphfh.github.io/roboink/)

[干扰双臂杂耍](https://ralphfh.github.io/roboink/#juggle) · [转动掌中方块](https://ralphfh.github.io/roboink/#hand) · [摇晃桥面](https://ralphfh.github.io/roboink/#bridge)

动图由三段 MuJoCo 仿真以不同倍速渲染。打开链接后，三个场景都在浏览器里实时运行，直接读取仿真状态做反馈控制。其中，过桥场景的背臂使用训练好的 PPO 策略。

<details>
<summary>另外四个示例</summary>

| [三碗套叠](https://ralphfh.github.io/roboink/#bowls) | [机械臂接球](https://ralphfh.github.io/roboink/#catch) |
| --- | --- |
| ![吸盘将红碗移到蓝碗上方](docs/preview.png) | ![球的实际飞行轨迹和移动中的接球碗](docs/catch.png) |
| [推盘 · IK / PPO](https://ralphfh.github.io/roboink/?task=push&policy=ppo) | [倒立摆](https://ralphfh.github.io/roboink/#balance) |
| ![机械臂将黄盘推向目标](docs/push.png) | ![小车移动以恢复平衡](docs/balance.png) |

**试试 [PPO 推盘](https://ralphfh.github.io/roboink/?task=push&policy=ppo)**。点击桌垫选定目标，然后切换右上角的 IK / PPO 开关，让两种控制器从同一起点推向同一目标。网络直接在浏览器中运行。[训练和评估指南](tools/rl/README.md)

</details>

## 嵌入项目网页

把下面这段 HTML 粘贴到论文主页，就能嵌入[三球杂耍](https://ralphfh.github.io/roboink/?embed=1&task=juggle)。仿真和渲染都在访客的浏览器里完成。

```html
<iframe src="https://ralphfh.github.io/roboink/?embed=1&amp;task=juggle" title="Three-ball cascade" allowfullscreen
        loading="lazy" style="width:100%; aspect-ratio:1.56; min-height:320px; border:0; border-radius:16px"></iframe>
```

`task` 可选 juggle、hand、bridge、bowls、catch、push、balance，URL 中的 `#push` 等片段优先。可加 `&paused=1` 暂停起播，`&view=solid` 或 `&view=regions` 切换初始画风。嵌入模式隐藏任务栏和录制工具。使用 `?embed=1&task=push&policy=ppo` 可以直接嵌入 PPO 推盘。过桥默认使用 PPO，`?task=bridge&policy=classic` 可切换为解析反馈。

如果要自行托管，运行 `npm run build`，通过 `npm run preview` 在本地检查效果。将 `dist/` 下的文件部署到静态目录，用该目录的网址替换上面代码中的演示地址。当前仓库通过 `gh-pages` 分支发布网页，单独推送 `main` 不会更新站点。

**数据范围**　Git 默认忽略 `public/local/`。生产构建只从 public 复制配置中列出的任务资源、图标和依赖许可。单文件也会内嵌所有配置的任务、数据和前端代码。**拿到构建文件的人都能读取内含的权重和轨迹**。URL 只决定打开哪个任务。仅展示轨迹时，请从配置中移除 weights、live 和其他无需分发的任务。模板没有自动部署流程。

## 快速开始

在 GitHub 点 **Use this template → Create a new repository**，选择新项目的可见性。克隆新仓库后，用 Node.js 22.12+（推荐 24）运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。使用支持 WebGL 2 的浏览器。要离线演示，运行 `npm run standalone`，双击生成的 **`portable/RoboInk.html`**。这个文件包含仿真引擎、渲染器和所选任务的数据，无需启动服务。常规网页构建使用 `npm run build`，预览使用 `npm run preview`。

### 七个演示

| 任务 | 怎么玩 | 控制方式 |
| --- | --- | --- |
| 双臂杂耍 `#juggle` | 点 **Nudge** 横向干扰最高的球，慢放观察球拍的接抛动作。 | 两条三关节机械臂根据球的位置、速度预测落点，用 IK 调整球拍。三颗球都是自由刚体，从空中起步，靠接触力改变方向。机械臂和扰动都位于同一平面。 |
| 手内转方块 `#hand` | 横向拖动方块设定目标角，松手后对齐最近的面。 | 五指手将自由方块推到中间再夹起，拇指和中指的电动指垫靠摩擦带动方块绕单轴旋转。用高度和角度反馈修正动作。 |
| 四足背臂稳杆 `#bridge` | 抬起桥面一端或拉杆顶，切换 **Classic / PPO**。 | 四足用 IK 和关节伺服对角小跑，脚底接触推动机身前进。机身能前后、上下移动及俯仰。背臂只有肩关节受控，杆的转轴无驱动。 |
| 三碗套叠 `#bowls` | 趁机械臂正在搬运，拖动蓝色底碗。套好的碗可以整组拖动。 | 状态机和逆运动学（IK）控制吸盘。碗沿三个方向平移，保持直立，用可切换的约束近似吸附和套叠。 |
| 机械臂接球 `#catch` | 点击 **Next throw** 轮换五条抛球轨迹，或拖起橙球后松手。光点标记球已经过的位置。 | 同一个 4 → 24 → 1 的 MLP 按两个水平轴分别预测落点，每秒更新 50 次。IK 和关节伺服驱动接球碗，MuJoCo 模拟飞行和接触。 |
| 推盘 `#push` | 拖动圆盘，点击桌垫更换目标。手动干预后停止自动换目标，重置可恢复。 | 推盘阶段可切换 IK 和 PPO。两种模式都用 IK 靠近、抬起和重新定位。 |
| 倒立摆 `#balance` | 拖动摆杆顶端，或点击 **Nudge** 对它施加短暂的力。 | 4 → 12 → 1 的 MLP 每秒读取 100 次小车位置、摆角和两者的速度，控制小车电机，力限制在 ±55 N。 |

运行 `npm run eval:showcase` 可以复测前三个演示。固定测试包括连续 240 秒杂耍（每 517 毫秒施加一次横向扰动）、30 次自动转动和 30 次模拟拖动，以及 10 组桥面冲击。测试期间失败不会自动重开。

接球和倒立摆都有 **MLP on / off** 开关。关闭时，接球臂保持起始姿态，倒立摆电机输出为零。每次切换都会重新开始当前预设抛球或恢复初始摆角。手动施加的扰动不会自动重放。

拖动空白处旋转视角，滚轮或双指缩放，Shift + 拖动平移。用 **Ink / Solid / IDs** 切换线稿、实体和区域编号。**Record → Stop** 录制最多 60 秒仿真时间，随后可拖动进度条、下载 JSON 或回到 **Live**。在对应任务中用文件夹按钮打开旧轨迹。按空格播放或暂停，R 重置任务，C 重置视角，F 全屏。

## 换成你的任务

场景入口是 [src/project.js](src/project.js)。单任务直接导出一个配置。多任务导出 `{ tasks: [first, second] }`，每个任务设置唯一的 `id`，默认展示第一个。如果已有实验结果，先走 **轨迹回放** 最快。如果要让观众施加扰动并观察机器人反应，使用 **实时控制**。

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

在上面的配置中去掉 recording，设置 `live: createMyController`。工厂接收 `{mj, model, data, weights}`，返回已初始化的 `{reset(), step()}`，每次 step 恰好推进一个物理步。完整实例见 [push.js](src/push.js)。可同时配置 recording 和 live，进入页面先播放轨迹，点 Live 重置并运行控制器。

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

需要像推盘示例那样拖动时，再提供 `interaction` 配置和控制器的 `puck`、`goal`、`setGoal(x,y)`、`grab(x,y)`、`release()`。多个物体的拾取可参考 [bowls.js](src/bowls.js) 的 `dragOrigin(info)`。默认交互在水平桌面上工作，`plane: 'xz'` 则在竖直平面拖动。三维自由拖拽需要修改 [viewer.js](src/viewer.js) 中的拾取平面和施力方式。

### 3. 控制线稿

[ink.js](src/ink.js) 用 WebGL 2 同时输出颜色和区域编号，比较八个方向的邻居后对轮廓柔化。默认同一个 body 的几何体共享编号，世界坐标系里的静态几何体各自独立。用 IDs 检查哪些轮廓会出现。

- `style({name, body, bodyId, index, group, rgba})` 按 geom 设置外观。相同的 `region` 值会合并区域。用 `hidden: true` 隐藏碰撞代理，`stroke` 控制描边亮度，`ink` 与 `solid` 可用十六进制颜色或 0–1 RGB 数组。
- 可用 `profile` 给出半径和高度组成的点列，生成碗壁这样的旋转曲面。支持 box、sphere、capsule、cylinder、ellipsoid、plane 和三角网格。渲染器使用纯色和正交投影，不显示纹理、透明混合、柔性体、肌腱、地形或 SDF。相机 Z 轴朝上，空间单位为米。样例的点阵和目标圈假定桌面位于 z=0。

## 复现示例控制器

仓库里包含三套权重。推盘使用强化学习，接球和倒立摆使用监督学习。

### 过桥稳杆

[训练环境](tools/rl/pole_env.py)从过桥 MJCF 取出原背臂、杆和电机，在受随机外力的滑台上训练。用线性二次调节器（LQR）初始化网络，再用 PPO 更新。网页中 4 → 32 → 1 的策略以 100 Hz 读取背臂和杆在世界坐标系中的角度及角速度，直接输出肩部力矩。腿部步态由独立控制器产生。

运行 `npm run eval:bridge` 可在完整的四足和桥面模型上复测。每组 20 秒，在 10 个不同相位分别施加周期性桥面冲击。PPO 和解析控制均通过 10 组，肩部力矩置零后通过 0 组。PPO 的杆倾角均方根为 1.87°，低于解析控制的 2.34°，峰值为 15.76°，高于解析控制的 9.51°。完整训练命令与判定条件见[训练说明](tools/rl/README.md#bridge-balance)。

### PPO 推盘

[训练脚本](tools/rl/train.py)用原生 MuJoCo 在 CPU 上并行采样，PyTorch 在 GPU 上进行策略推理和 PPO 更新。8 → 64 → 64 → 2 的网络以 25 Hz 输出两项关节增量，三处俯仰关节联动，让推杆保持竖直。训练时从推杆接近圆盘的状态开始，网页上由 IK 完成前后衔接。

按[安装说明](tools/rl/README.md)准备好 CUDA 版 PyTorch 和 Python 依赖后，在项目根目录运行以下命令。

```sh
python tools/rl/train.py --device cuda --out runs/push
npm run eval:push -- --weights runs/push/actor.json --seed 20261218 --trials 128
```

省略 `--weights runs/push/actor.json` 即可测试仓库自带的策略。在固定起点、128 个随机目标和 8 秒仿真时限下，IK 与 PPO 均完成全部目标，平均用时分别为 3.25 秒和 2.41 秒。把 PPO 输出置零后，成功次数为 0。两种模式的速度限制和接触高度不同，时间差不能单独归因于强化学习。

### 接球与倒立摆

运行 `npm run train` 会使用固定种子和 Adam 重新训练，覆盖 `public/catch.json` 和 `public/balance.json`。运行 `npm test` 会用 MuJoCo WASM 检查任务、控制逻辑、加载、渲染所用几何变换和轨迹插值。

- [接球网络](tools/train_catch.js)用合成抛体状态和解析落点监督训练，输入为单个水平轴上的位置、球高、该轴速度和竖直速度，预测球落到 0.258 米高度时的水平坐标。5,000 个留出状态的单轴平均绝对误差为 5.22 毫米。[仿真测试](test/catch.test.js)另行检查五次预设抛球和三次手动落球后球是否留在碗里。
- [倒立摆网络](tools/train_balance.js)学习模仿极点配置得到的线性反馈控制器。[仿真测试](test/balance.test.js)检查 32 组初始条件，2.5 秒后小车位置偏差均小于 1 厘米，摆角偏差均小于 0.01 弧度。两套网络都做了输出层置零对照。这些结果仅覆盖给定的仿真条件，过晚松手或过强扰动仍可能失败。

## 来源

交互形式受 [Sydekick Robotics 的任务展示](https://sydekickrobotics.com/blog/training-robots-for-the-factory-floor)启发。场景、控制器、渲染和训练代码均独立实现，项目未使用 Sydekick 的素材或权重。运行时使用 [MuJoCo WASM](https://github.com/google-deepmind/mujoco/tree/main/wasm) 和 [Three.js](https://threejs.org/)，相应许可见 [public/licenses](public/licenses)。
