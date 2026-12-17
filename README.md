# RoboInk

把 MuJoCo 任务嵌入论文主页，或者导出为可离线打开的单个 HTML。支持实时控制、拖拽扰动、轨迹记录和回放。物理仿真与 WebGL 2 渲染都在浏览器里运行。

![RoboInk 推盘任务运行截图](docs/preview.png)

## 快速开始

在 GitHub 点 **Use this template → Create a new repository**，选择新项目的可见性。克隆新仓库后，用 Node.js 22.12+（推荐 24）运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。使用支持 WebGL 2 的浏览器。要离线演示，运行 `npm run standalone`，双击生成的 **`portable/RoboInk.html`**。这个文件包含仿真引擎、渲染器和所选任务的数据，无需启动服务。常规网页构建使用 `npm run build`，预览使用 `npm run preview`。

### 试试推盘

- 拖动黄色圆盘改变初始条件，松手后观察机械臂重新规划。点击桌垫选择目标，超出工作区的目标会被限制在可达范围内。第一次手动干预会停止自动换目标，重置可恢复。
- 拖动空白处旋转视角，滚轮或双指缩放，Shift + 拖动平移。用 **Ink / Solid / IDs** 切换线稿、实体和区域分割图。
- **Record → Stop** 录制最多 60 秒仿真时间，随后可拖动进度条、下载 JSON 或回到 **Live**。文件夹按钮可打开同一模型的轨迹。按空格播放或暂停，R 重置任务，C 重置视角，F 全屏。
- 示例是原创四自由度推杆臂，用解析逆运动学和位置伺服控制。圆盘可以在平面内移动、旋转，并有少量竖直行程。推杆与圆盘的接触和台面摩擦由 MuJoCo 求解，拖动通过有界弹簧阻尼力实现。默认任务没有训练权重。

## 换成你的任务

场景入口是 [src/project.js](src/project.js)。如果已有实验结果，先走 **轨迹回放** 最快。如果要让观众施加扰动并观察机器人反应，使用 **实时控制**。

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
  title: 'My rollout',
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

需要像推盘示例那样拖动时，再提供 `interaction` 配置和控制器的 `puck`、`goal`、`setGoal(x,y)`、`grab(x,y)`、`release()`。默认交互在水平桌面上工作。三维自由拖拽需要修改 [viewer.js](src/viewer.js) 中的拾取平面和施力方式。

### 3. 控制线稿

[ink.js](src/ink.js) 用 WebGL 2 同时输出颜色和区域编号，比较八个方向的邻居后对轮廓柔化。默认同一个 body 的几何体共享编号，世界坐标系里的静态几何体各自独立。用 IDs 检查哪些轮廓会出现。

- `style({name, body, bodyId, index, group, rgba})` 按 geom 设置外观。相同的 `region` 值会合并区域。用 `hidden: true` 隐藏碰撞代理，`stroke` 控制描边亮度，`ink` 与 `solid` 可用十六进制颜色或 0–1 RGB 数组。
- 支持 box、sphere、capsule、cylinder、ellipsoid、plane 和三角网格。渲染器使用纯色和正交投影，不显示纹理、透明混合、柔性体、肌腱、地形或 SDF。相机 Z 轴朝上，空间单位为米。样例的点阵和目标圈假定桌面位于 z=0。

## 嵌入项目网页

将构建后的 dist 内容放入站点的一个子目录。资源使用相对路径，服务器需正确返回 .wasm 文件。以下示例假定目录名为 roboink。

```html
<iframe src="./roboink/?embed=1" title="Interactive robot demo" allowfullscreen
        loading="lazy" style="width:100%; aspect-ratio:1.56; border:0; border-radius:16px"></iframe>
```

可加 `&paused=1` 暂停起播，`&view=solid` 或 `&view=regions` 切换初始画风。嵌入模式隐藏品牌和录制工具。

**数据范围**　`public/local/` 被 Git 忽略，Vite 构建仍会把 public 整个复制到 dist。单文件版本会内嵌指定模型、资产、轨迹、权重及打包的前端代码。对外分享前请核对内容。只需展示行为时，可仅提供回放数据并移除 weights 和 live。模板没有自动发布流程。

## 验证与来源

`npm test` 在 Node.js 中运行 MuJoCo WASM，检查推盘与扰动恢复、模型加载、几何变换、轨迹插值及 MLP 推理和控制频率。新增任务后也应在实际浏览器验证画面和交互。

交互形式受 [Sydekick Robotics 的任务展示](https://sydekickrobotics.com/blog/training-robots-for-the-factory-floor)启发。此仓库独立实现了示例模型、控制器和渲染代码。运行时使用 [MuJoCo WASM](https://github.com/google-deepmind/mujoco/tree/main/wasm) 和 [Three.js](https://threejs.org/)，相应许可见 [public/licenses](public/licenses)。
