# Playlines 球场比例修正验收记录 v2.0

2026-12-11 本地验收通过。CB-T01–CB-T19 共 61 个验证点全部通过，A01–A51 回归无失败，A48 双端目检通过。开发基线为 `dev` 的 `bffe119`，实现提交为 `0299e8f0255d3f93d5a3fb123ff17111067221fd`。同一份源码构建的分发、隔离和回退版本依次为 `7d9fc2c0adf7de8827`、`e8095289a9b9b2b0d1`、`eecc28efc9d9b5c1d6`。[产品规格](<Playlines 篮球场比例修正产品需求规格 v2.0.md>) · [测试用例](<Playlines 篮球场比例修正测试用例 v2.0.md>) · [FIBA 场地规范](https://www.venueguide.fiba.basketball/vanue-design)

## 视口与测量

| 环境 | CSS 视口 | 播放器矩阵 | 证据 |
| --- | --- | --- | --- |
| Chromium 桌面 D | 1440 × 900 | 半左、半右、全左、全右 × 普通和演示，8 组 | [32 组详细数据][player03] · [桌面半场截图][desktop] |
| Chromium 触控竖屏 P | 390 × 844 | 同四方向 × 两种模式，8 组。半场场线约 289.54 × 310.22 px，全场约 299.76 × 160.58 px | [32 组详细数据][player03] · [半场截图][portrait] |
| Chromium 触控横屏 L | 844 × 390 | 同四方向 × 两种模式，8 组。演示中半场场线约 198.33 × 212.50 px，全场约 396.67 × 212.50 px | [32 组详细数据][player03] · [全场截图][landscape] |
| Chromium 触控竖屏 Pmin、Pwide | 320 × 568、430 × 932 | 半右、全右 × 两种模式 × 两个视口，8 组 | [32 组详细数据][player03] |
| iOS Safari | iPhone 18 Pro 模拟器，iOS 27.2，Safari 27.2 `8625.2.8.10.7`。可视区 P 402 × 714，L 750 × 292 | 半右和全左分别同会话旋转、触控。半场 P 约 299.08 × 320.45、L 121.04 × 129.69 px；全场 P 约 309.65 × 165.88、L 242.08 × 129.69 px。 | [实测 JSON][ios-summary] · [半场竖屏][ios-portrait] · [全场横屏][ios-landscape] |

场线内缘和中线轴按 M1、M2 测量，屏幕尺寸用 SVG 的 CTM 换算。旧坐标及同帧时间用 M3 比较。PNG 使用真实下载后的像素边缘与 SVG 对照。逐帧可读性另用 M5 判读。

## 场线、布局和呈现入口

| 验证点 | 预期 | 实测与覆盖 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| CB-T01.1 | 全场 28 × 15 m，两方向同底图，中线 x=14 m 且垂直 | 双向、两种配色各量得 28.00 × 15.00 m。中线两端 x 均为 14.00 m，篮圈和半场端线图元一致。 | 通过 | [八组实绘几何][geometry] |
| CB-T01.2 | 半场 14 × 15 m，单篮端，半中圈面向场内 | 左右攻和两种配色均量得 14.00 × 15.00 m。左攻中线 x=14，右攻中线 x=0。均仅一个篮圈，半中圈向场内。 | 通过 | [八组实绘几何][geometry] |
| CB-T01.3 | 半场与对应全场裁切按同米制叠合，横长减半，纵宽相同 | 两套配色的左右半场分别与全场相应端叠合。端线、篮板、限制区、罚球与三分弧的平移误差 ≤0.02 m。 | 通过 | [裁切叠合坐标][geometry] |
| CB-T01.4 | 场线名义宽 0.05 m，画布留白独立 | 共八组边界和中线按 0.05 m 描边，内缘尺寸独立于半场 17.6 × 19.2 m 和全场 34 × 19.2 m 的底板。 | 通过 | [描边与边界坐标][geometry] |
| CB-T02.1 | 全场篮点 (1.575,7.5)、(26.425,7.5)，半场左 (1.575,7.5)、右 (12.425,7.5)，篮板平行相邻端线 | 全左／右圆心为 (1.575,7.500)、(26.425,7.500)，半左／右为 (1.575,7.500)、(12.425,7.500)。各篮板两端 x 相同，位于篮圈靠底线侧。 | 通过 | [两端图元量测][geometry] |
| CB-T02.2 | 罚球线深 5.80 m、长 3.60 m，限制区宽 4.90 m，纵边 y=5.05、9.95 m，圆弧半径 1.80 m | 罚球线最远边 5.800 m，长 3.600 m，限制区外缘 y=5.050、9.950 m。中圈及罚球半圆按描边外缘核对为 1.80 m。 | 通过 | [罚球线与圆弧量测][geometry] |
| CB-T02.3 | 底角外缘 y=0.90、14.10 m，三分弧外半径 6.75 m，连续接于约 2.990 m | 两条底角线描边外缘 y=0.900、14.100 m，外半径 6.75 m，圆弧与边线在端线深度约 2.99 m 连续相接。 | 通过 | [三分线采样][geometry] |
| CB-T02.4 | 无撞人弧外半径 1.30 m，直线长 0.375 m，末端距底线 1.20 m | 左右弧外半径 1.30 m，近端直线深度从 1.20 至 1.575 m，长度 0.375 m。 | 通过 | [无撞人区采样][geometry] |
| CB-T03.1 | 各视口、场型、模式场线比例正确，CTM 两轴差 ≤1% | 32 组均符合 14∶15 或 28∶15，CTM 等比 | 通过 | [播放器矩阵][player03] |
| CB-T03.2 | 中圈、篮圈、圆形进攻与持球标、方形防守标等比，两队 1–5 可辨 | 32 组图形尺寸断言通过。竖屏半场和横屏全场截图逐号核对，持球环可辨 | 通过 | [测量][player03] · [竖屏][portrait] · [横屏][landscape] |
| CB-T03.3 | 十人、场线及界外锚点可见，控件无覆盖，横向溢出 ≤1 px | 每组十人、一个已录界外锚点，无横向溢出 | 通过 | [测量][player03] · [横屏截图][landscape] |
| CB-T03.4 | 竖屏按图收紧，横屏左场右控，桌面讲解场外，触控目标和滑块高 ≥44 px | 手机主按钮和滑块最低均 44 px，竖屏舞台与实绘高差过 2 px 门槛，横屏和桌面最大等比适配 | 通过 | [逐布局测量][player03] |
| CB-T04.1 | 暂停时进出／旋转，同时间、同帧及同设置，场线仍正确 | Chromium 半右、全左各走原生、拒绝和触控旋转三条路径，从 4.2 s 保留原设置。iOS 两场型均由 2.4 s 进横屏，在第二分支、防守过滤、时间定位、0.1 s、1.5× 设置下步进到 2.5 s，转回仍为 2.5 s，场线等比。 | 通过 | [Chromium 六组][player04] · [原生旋转与设置][ios-summary] |
| CB-T04.2 | 切换过程中继续按所选倍速前进，暂停定格，恢复后继续 | Chromium 实测约 0.5×。Safari 模拟器在播放中竖横切换实测半场 1.501×、全场 1.506×，暂停分别定格于 7.825、7.726 s，原生触控续播后继续前进。Safari 暂停由测试脚本触发实际按钮。 | 通过 | [Chromium 进度][player04] · [Safari 状态与倍速][ios-summary] |
| CB-T04.3 | 原生退出、Esc 和页内退出恢复焦点，手机可触控退出与步进，iOS 通过安全区 | Chromium 三种退出与焦点通过。Safari 两种场型均原生触控退出并再步进 0.1 s，2.5→2.6 s。横屏下一步 y=149.14 px，回竖屏后半场、全场分别在 y=611.31、413.47 px，与初始一致。主控和滑块高 44 px，标题与退出均在可视区内。 | 通过 | [退出与焦点][player04] · [Safari 触控与安全区][ios-summary] |
| CB-T05.1 | 场型示意比例正确，半场单篮，真实创建半场和两个全场方向 | 三端分别真实新建半右、全左和全右，共 9 组。场型小图实绘 46.67 × 50、93.33 × 50 px，半场仅单篮端。 | 通过 | [画板测量][editor] |
| CB-T05.2 | 三端旧作品的四场型、主画板、动作／事件和帧带完整 | 三视口四方向共 12 组。主板、帧带、动作和事件预览逐项测量。 | 通过 | [画板测量][editor] · [桌面示例][editor-screen] |
| CB-T05.3 | 缩放后选帧、选人连续，布局无叠压 | 12 组重排视口与编辑状态对照。保持原帧和原球员，画板、控件和帧带无叠压。 | 通过 | [旋转及切换结果][editor] |
| CB-T06.1 | 列表、图片、步骤、放大、组图和图例都保有真实场线 | D、P 的浏览器报告共 220 项入口量测，真实比赛区尺寸经过 M2 | 通过 | [入口矩阵][surfaces] |
| CB-T06.2 | 单图切换、步骤跳转、组图、球权与文字一致 | D、P 通过同帧、同线路过滤与球权对照，并记录文字版 | 通过 | [入口矩阵][surfaces] · [文字版][surface-text] |
| CB-T06.3 | 场内仅有两队 1–5，边注在场外，装饰图按底层场线测量 | 两端号码及边注、拥挤避让和装饰图场线断言通过 | 通过 | [入口矩阵][surfaces] |

## 坐标、时序和旧作品

| 验证点 | 预期 | 实测与覆盖 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| CB-T07.1 | 旧场角、中心、[20,35] 投影正确，左右方向不改变保存坐标的屏幕位置含义 | 四组合旧角和中心对照独立期望，投影误差 ≤10⁻⁶ m。[20,35] 的 X 半场约 2.378641 m、全场约 4.757282 m，Y 均约 4.969880 m。 | 通过 | [坐标和逆变换][geometry] |
| CB-T07.2 | 各坐标可逆且无截断，界外方向与距离保留，方向切换不改保存值 | 32 个旧点 × 四组合，含四侧以及旧曲线极限样本。正逆误差 ≤10⁻⁶；同向坐标单调，无截断。 | 通过 | [往返数据][geometry] |
| CB-T07.3 | 路线、飞球、锚点和控制点统一投影，视觉避让不改变真实点 | 分别量了 token 真实锚点、路线画出的首段、终点、曲线控制点和飞球圆心。拥挤时号码移动，逻辑锚点保留。 | 通过 | [实际图元坐标][geometry] |
| CB-T08.1 | 四侧界外夹具和 30 个实战发球点、联系线、开球路径正确且完整可见 | 验收全部 30 个 F2 界外锚点及 16 个四侧夹具锚点。点、引线和传球起点在真实位置，号码仍在场内。 | 通过 | [46 个实测锚点][geometry] · [界外 PNG][png-inbound] |
| CB-T08.2 | 旧 30° 墙和卡位由米制向量计算，误差 ≤1°，避让方向一致 | 30° 旧墙映射后半场约 18.04°、全场约 33.08°。原位、避让墙与反向场型均符合向量期望，卡位长轴亦按同法通过，容差为 1°。 | 通过 | [墙形与卡位实绘][geometry] · [避让 PNG][png-wall] |
| CB-T08.3 | 太阳 06 和 WNBA 03–05 保持已录锚点，WNBA 06 结束，牛角后门 03–04 无短墙 | 太阳 06 的 o2 墙在 [49,53]。WNBA 03–05 保持 [46,33]、旧角 12°，06 无墙。牛角后门 03–04 均无墙。动作过滤总计 45 组，真墙每帧只画一次。 | 通过 | [实际图元及过滤组合][geometry] |
| CB-T09.1 | 投篮和篮板命中正确篮点，右篮显式绑定在改为左攻后仍为 (26.425,7.5) | 四场型检查投篮与篮板。`cba-baseline-lob-10`、`wnba-inbound-lane-jump-11` 实际编辑改左攻后明确右篮仍命中 | 通过 | [78 组篮点与轨迹][player09] |
| CB-T09.2 | 旧四个篮点及旧生成器舍入可识别，固定与相邻自由点按原坐标 | 覆盖 X=130、770、84、816 及 85.56、90.67 和镜像，固定点及固定锚点直接投影 | 通过 | [旧端点实测][player09] |
| CB-T09.3 | 自动弧与飞球对齐新篮点，独立控制点、实战接触点保留 | 自动弧、固定控制点、释放与近筐抽样通过。权威抢断和封盖独立取样 | 通过 | [球路实测][player09] · [接触点实测][player10] |
| CB-T10.1 | 三权威事件的起飞、接触两侧、球权和接触标记相符 | WNBA 07 为 3.66／4.10 s，CBA 10 为 5.93／6.32 s，FIBA 12 为 4.89／5.16 s。前后各 0.001 s、飞行中点及末帧通过 | 通过 | [事件时点与坐标][player10] |
| CB-T10.2 | 同刻回放、静态和编辑预览一致，仅一套权威事件，步进与滑块一致 | 三例记录同一接触、预览与定帧结果，切防守线路无重复普通球路，0.1 s 步进命中接触 | 通过 | [权威事件结果][player10] |
| CB-T10.3 | 死球无持球无飞球，松脱轨迹和终点保留，改方向不移接触点 | 松脱球从 [81,56] 经 [71.5,58.5] 到 [62,61]，末帧静止点约 (17.6699,9.3554) m。全程无持球，封盖死球仍无飞球 | 通过 | [松脱及死球记录][player10] |
| CB-T11.1 | F2 对照旧时间轴，非篮筐点与旧采样、分支和球权相等 | 24 套 271 帧、247 段、826 个采样。受控 L 路线半时旧坐标为 [36.222222,20] | 通过 | [旧时轴逐段对照][history] |
| CB-T11.2 | 牛角后门、全场长传后续守住原球权并命中右篮 | 牛角后门 05 用 1.80–2.42 s，o1 [22,51]→o5 [43,79]。长传 08 用 2.50–3.75 s，o4 [1.6,68]→o5 [89,53]，09、10 核对通过 | 通过 | [传接球实测][history] |
| CB-T11.3 | 四个挡拆接点和两组三分仍符合区位，18 个出手逐例比对 | 底角、外线、限制区和接球位置的独立断言通过，18 个出手的样本见记录 | 通过 | [区位与出手样本][history] |
| CB-T11.4 | D、P 人工核对 A48、真伪掩护、换防和封盖 | 已判读 `k-1`–`k-3`、WNBA 假掩护／背掩护 04／07／08、湖人换防 08／10、FIBA 封盖 11／12，保留两端共 20 张证据 | 通过 | [具体帧与截图索引][history] · [封盖截图][history-block] |
| CB-T12.1 | 投影后点位、拖动预览、松手和事件落点与旧坐标一致 | 44 组实际鼠标、名单原生拖放和触屏输入，含四场型、界外、途经点、终点与接触点。所有输入偏差 ≤0.3 个旧百分点。 | 通过 | [输入坐标矩阵][editor] |
| CB-T12.2 | 保存重开只改意图字段，预览和导出均用相同坐标 | 12 组核对预览、保存、恢复及场上位置和实际 PNG。保存重开精确一致，未关联内容保持。 | 通过 | [保存测量][editor] · [编辑后 PNG][editor-positions] |
| CB-T12.3 | 撤销／重做精确还原，插入和重排遵循相邻帧规则 | 13 组记录撤销、重做、插入、复制、重排和相邻帧复核。原值和修改值分别精确恢复。 | 通过 | [编辑时序测量][editor] |
| CB-T13.1 | 同源升级保留旧正式版、草稿、分支、来源及设置 | 旧应用实际写入个人正式版、独立草稿、两情景及法国封盖来源快照。升级、播放、实际下载、刷新和回退后内容深比较一致。原进度 2.4 s、绕后情景、进攻过滤、0.1 s、时间定位和 1.5× 原样读回。 | 通过 | [旧存档与播放设置][history-upgrade] |
| CB-T13.2 | 复制及原样确认保留固定端点、真墙和权威事件，教学原版一致 | 四组对照固定传球、真墙、接触事件和当前分支。原样确认及移动旁观球员保留端点、控制点、权威事件与出处，其教学源数据深比较一致。 | 通过 | [副本保真测量][editor] |
| CB-T13.3 | 冲突继续复核，修复后正式版、预览和导出同步 | 修改后待复核草稿刷新可恢复，正式版仍读旧数据。修复为 o3 接续持球及出手后，回放、图片、步骤、文字和实际 PNG 同步。 | 通过 | [冲突修复数据][editor] · [修复后图片][editor-repair] |

## 文件、生成、离线与发布准备

| 验证点 | 预期 | 实测与覆盖 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| CB-T14.1 | 实际 PNG MIME、签名、解码、比例及圆形标记正确 | D、P 共 18 张真实下载，半场 1056 × 1152，全场 2040 × 1152 px。场线像素内缘及圆标符合 M4 | 通过 | [PNG 逐文件测量][player14] |
| CB-T14.2 | 逻辑点、号码、路线、接触与引线和同帧 SVG 相符 | 滤镜、封盖、抢断、界外、短墙和球衣避让通过像素与 SVG 对照 | 通过 | [PNG 对照][player14] · [避让墙][png-wall] · [界外和抢断][png-inbound] |
| CB-T14.3 | 纯图无边注、时钟等，文件名与帧号正确 | 开启边注后实际下载仍为纯图，教学以时间命名，个人 `-01.png`、`-02.png` 命名通过 | 通过 | [下载记录][player14] |
| CB-T15.1 | 11、12 帧 ZIP 可解包，CRC 和帧序正确 | 两案例分别从图片版、组图下载，四个归档解包及 CRC 通过，双入口包字节相同 | 通过 | [逐帧记录][player15] · [11 帧 ZIP][zip-wnba] · [12 帧 ZIP][zip-fiba] |
| CB-T15.2 | ZIP 中每张 PNG 均可解码，比例和静态纯图通过 | 23 张图逐张检查像素场界、输出倍率、号码和遮蔽 | 通过 | [逐帧 PNG 与 CRC][player15] |
| CB-T15.3 | 起中末及事件帧与图片、步骤和讲解一致，连续下载无混图 | WNBA 防守过滤和 FIBA 封盖逐帧对照，单图与 ZIP 对应帧字节相同 | 通过 | [球权、线路与文件][player15] |
| CB-T16.1 | 固定模型两场型通过真实 HTTP 请求，来源标识和篮点正确 | 本机模型替身实际收到两条新请求，旧版留样另有一条。两场型 M2 及投篮／篮板点通过 | 通过 | [测试模型请求与预览][generated] |
| CB-T16.2 | iframe 无横溢，390 px 预览宽 ≥330 px，触控目标及步进通过 | P 半场约 347.99 px、全场约 348.00 px，按钮与滑块高均 44 px。D、P、L 共 6 组 | 通过 | [六组 iframe 数据][generated] · [竖屏半场截图][generated-portrait] |
| CB-T16.3 | 刷新恢复输入与旧结果，继续编辑保留来源和帧坐标 | F4 的两套新生成及历史记录恢复，继续编辑断言通过 | 通过 | [恢复与画板接入][generated] |
| CB-T17.1 | 新 HTML 断网打开，场线、方向、首末帧与 iframe 相符 | D、P、L 断网浏览器打开半场、全场和旧记录重导档，场线完整且无脚本加载错误 | 通过 | [离线记录][offline] · [半场 HTML][html-half] · [全场 HTML][html-full] |
| CB-T17.2 | 离线步进 0.2→0.1 s，选末帧、暂停和重播，画面及球权与在线一致 | 新版三种档案的三端交互均通过，末帧 d4 收下篮板 | 通过 | [离线时点与球权][offline] |
| CB-T17.3 | 旧 HTML 继续离线回放，旧记录重导换新底图 | 旧原档三端离线观看和步进通过，同记录重导使用新 (14∶15) 场线 | 通过 | [旧版 HTML][html-old] · [重导 HTML][html-rebuilt] · [离线记录][offline] |
| CB-T18.1 | Node、Worker 冷启动，资源齐全，两个场型回放和实导出过 M2、M4 | Node 与打包 Worker 实际冷启动。两端半场 PNG 场界量得 840 × 900、全场 1680 × 900 栅格像素。浏览器实绘半场约 336.87 × 360.94、全场约 673.75 × 360.94 CSS px。 | 通过 | [宿主、浏览器和 PNG 测量][platform-build] |
| CB-T18.2 | 旧预缓存正确升级，断网重开能恢复和编辑 | 用同一浏览器来源先加载旧版，再激活新版。唯一新缓存的 16 个资源与在线文件逐项一致。断网可重开、读取旧草稿、继续编辑、保存并刷新。 | 通过 | [缓存键及逐资源比对][platform-build] |
| CB-T18.3 | 默认 23 套／259 帧，隔离 24 套／271 帧，回退仍可读原课程和个人副本 | 默认 23 套／259 帧，隔离 24 套／271 帧。默认直达隔离课和原始数据请求受阻。切换到回退构建后原示范、旧法国封盖正式副本、出处与无持球事件均可重读。 | 通过 | [清单、回退与隔离][platform-build] |
| CB-T19.1 | A01–A51 自动通过及 A48 人工判读，沿用新比例门槛 | A01–A51 为 50 项自动通过，A48 自动断言通过及桌面、竖屏人工通过，0 项失败。初跑 A48 的断言混用了旧绘图单位，改用实绘锚点后复跑。 | 通过 | [PRD 最新日志][prd-final] · [A48 帧索引][history] |
| CB-T19.2 | 生成、实战、构建及增量自动化统一在候选提交退出 0 | 七条构建与测试命令全部退出 0。生成单测 5 项通过，实战数据和渲染 12 项通过。生成 UI、实战编辑与回退，以及增量浏览器全量测试通过。 | 通过 | [最终退出码][exit-log] · [生成 UI][gen-log] · [实战回归][comp-log] · [增量日志][court-log] |
| CB-T19.3 | 旧场线负例、不同轴拉伸负例均失败，新实现通过同样断言 | 旧半场与全场都量得 679.80 × 410.85 CSS px，等比时仍被比赛区比例断言拒绝。拉伸负例两轴约为 34.09 和 7.81 px/m，等比断言拒绝。新版两场型均通过相同测法。 | 通过 | [旧新对照测量][negative] · [旧半场][old-half] · [新版半场][new-half] · [拉伸负例][stretch] |

## 证据归档与复跑

### A48 和实战画面判读

- `roll` 的 `k-1` 可辨五组同号对位，防守 1 号在持球 1 号靠篮一侧。到 `k-2`，4 号上提后在防守 1 号附近站定，4 号防守者跟进。到 `k-3`，持球 1 号的线路从短墙持球侧绕过，其余接应和盯防站位可辨。三帧均由进攻 1 号持球。[开场][a48-open] · [上提掩护][a48-wall] · [借掩护][a48-drive]
- WNBA 例 04、07 仅见跑位与对位，没有站定短墙。08 出现 o3 的背掩护短墙，o1 保持球权。湖人例 08 可见 d4 接中锋、d1 外移，10 可见 d4 转接持球人和 d5 恢复内线。法国例 11 为进攻 2 号持球，12 的封盖标记位于两名 2 号接触处，落定无持球。[双端逐帧截图索引][history]

### 复跑命令

Node.js 22.20.0，使用本机 Google Chrome 158.0.8127.108 的全新浏览器上下文。原始下载和逐项 JSON 位于 `test-results/court-v2`，其中 `player` 保存视口矩阵、PNG 和 ZIP。AI 用例使用本机 HTTP 模型替身，记录发给替身的模型 ID 和测试提示。发布后的生产复验单独记录。

```sh
npm run build
npm run build:worker
npm test
# 另一个终端启动 npm run dev，再跑浏览器回归。
npm run test:browser
npm run test:generate
npm run test:competition
npm run test:court
```

可设置 `PLAYWRIGHT_CHROMIUM` 指向本机 Chrome。单项和组合输出可从新增脚本复跑，如 `node tests/court-history.mjs CB-T18` 及 `node tests/court-surfaces.mjs CB-T06`。

Safari 使用 Xcode 27.2 的 iPhone 18 Pro 模拟器，实际旋转、触控进入、步进、退出、播放和续播。测试观察脚本点击实际暂停按钮，绕开 XCTest 等待页面空闲的限制。两场型均有 XCUITest 成功日志。物理设备本轮未参与。[iOS 复跑命令][ios-runner] · [半场原生测试日志][ios-half-log] · [全场原生测试日志][ios-full-log]

### 修复与复跑记录

- 首轮 A48 的断言以旧图稿单位读取球衣平移，导致与新版视框宽度的比较失效。改用实绘逻辑锚点后，自动断言与逐帧目检均通过。[首轮回归][initial-prd] · [最终回归][prd-final]
- 首轮生成回归在窗口缩小后点击了部分露出的 iframe，点击停在外层。先将 iframe 完整滚入可视区，再用实际指针点击，0.1 秒步进与离线导出均通过。[初次生成日志][gen-initial] · [最终生成日志][gen-log]
- Safari 模拟器中，半场演示从横屏回竖屏后，球场高度保持约 410.17 px，舞台内容高度却从 459.17 px 扩到 791.81 px。移除窄屏演示的弹性扩展后，「下一步」回到原来的 y≈611.31 px。

## iPhone 横竖屏补测

根据 iPhone 反馈，补测了直接在横屏打开普通回放的路径。原版在 Safari 750 × 292 CSS px 时把普通半场绘成约 724 × 790 CSS px，「下一步」位于 y≈1285。Chromium 568 × 320 CSS px 下，原版普通回放和演示的「下一步」分别位于 y≈975、792。

短横屏的普通回放和演示均将球场与播放控件并排。普通回放滚到播放区后，完整球场、进度、播放和步进在同一屏内。竖屏继续把控件放在球场下方，可以从打开、播放到退出演示全程使用竖屏。补测包含直接横屏进入、横转竖、退出、0.1 秒触控步进，以及单独在 320 × 568 竖屏打开并操作。半场和全场场线分别保持 14∶15、28∶15。[Chromium 播放器逐组测量][phone-player]

从横屏的附加设置进入演示时，控制区滚回顶部显示播放和步进，所选倍速保留。568 × 240 的半场普通回放实绘画布为 132 × 144 CSS px，演示为 111.83 × 122 CSS px。播放区无横向溢出，主按钮和进度条触区保留至少 44 CSS px。

画板在 390 × 844 竖屏和 568 × 240 短横屏都可从空白处滑到工具区，再直接拖动球衣。两组都将防守 5 号保存到目标 [25,67]，误差小于 0.001 个旧百分点。AI iframe 与独立 HTML 也在短横屏将球场和主控并排，逐组测试半场和全场的触控、0.1 秒步进和离线打开。原竖屏预览可继续使用。AI 使用本地模型替身。[画板触控][phone-editor] · [AI 预览][phone-ai] · [离线 HTML][phone-offline]

iPhone 18 Pro 模拟器的 Safari 27.2 完成三组原生验收。半右和全左均直接横屏加载，普通回放步进到 2.5 秒，横屏演示步进到 2.6 秒，转回竖屏继续步进到 2.7 秒并退出。单独竖屏打开半场也能触控步进和退出。横屏普通回放滚到球场后，完整场线和四个主控同屏。Safari 显示工具栏时的 750 × 292 视口仍可操作演示步进和退出。真实设备本次不可用。[Safari 实测][phone-safari] · [横屏截图][phone-safari-landscape] · [竖屏截图][phone-safari-portrait]

本次本地分发构建为 `2ad27040a7d9105520`，隔离构建为 `59857cd2c7cc736749`。两种构建、A01–A51、生成测试、实战展现及球场增量均通过。对照 A48 及实战人工范围的 20 张重跑截图，全部与上一轮已目检截图一致。运行 `PLAYLINES_URL=http://127.0.0.1:4317/ node tests/court-player.mjs phone-orientation` 可复跑手机方向测试。[回归退出码][phone-exits] · [原生复跑命令][ios-runner]

[geometry-test]: ../tests/court-geometry.test.mjs
[host-test]: ../tests/court-host.mjs
[history-test]: ../tests/court-history.mjs
[execution]: <Playlines 篮球场比例修正研发执行 Spec v2.0.md>
[player03]: ../test-results/court-v2/player/CB-T03.json
[player04]: ../test-results/court-v2/player/CB-T04.json
[player09]: ../test-results/court-v2/player/CB-T09.json
[player10]: ../test-results/court-v2/player/CB-T10.json
[player14]: ../test-results/court-v2/player/CB-T14.json
[player15]: ../test-results/court-v2/player/CB-T15.json
[desktop]: verification/court-v2/chrome-desktop-half.png
[portrait]: ../test-results/court-v2/player/CB-T03-P-half.png
[landscape]: ../test-results/court-v2/player/CB-T03-L-full.png
[editor]: ../test-results/court-v2/court-editor.json
[editor-screen]: ../test-results/court-v2/CB-T05.2-half-right-D.png
[editor-positions]: ../test-results/court-v2/CB-T12.2-edited-player.png
[editor-repair]: ../test-results/court-v2/CB-T13.3-repaired.png
[surfaces]: ../test-results/court-v2/CB-T06.json
[surface-text]: ../test-results/court-v2/CB-T06-D-text.png
[history]: ../test-results/court-v2/CB-T11.json
[history-block]: ../test-results/court-v2/CB-T11.4-P-fiba-france-hedge-recover-block-12.png
[png-wall]: ../test-results/court-v2/player/CB-T14-D-separated-wall.png
[png-inbound]: ../test-results/court-v2/player/CB-T14-D-wnba-inbound-lane-jump.png
[zip-wnba]: ../test-results/court-v2/player/CB-T15-wnba-inbound-lane-jump-images.zip
[zip-fiba]: ../test-results/court-v2/player/CB-T15-fiba-france-hedge-recover-block-group.zip
[generated]: ../test-results/court-v2/CB-T16.json
[generated-portrait]: ../test-results/court-v2/CB-T16-half-P.png
[offline]: ../test-results/court-v2/CB-T17.json
[html-half]: ../test-results/court-v2/CB-T17-half.html
[html-full]: ../test-results/court-v2/CB-T17-full.html
[html-old]: <../test-results/court-v2/CB-T17-旧版.html>
[html-rebuilt]: <../test-results/court-v2/CB-T17-旧记录重导.html>
[initial-prd]: ../test-results/court-v2/prd-first.log
[old-half]: ../test-results/court-v2/CB-T19.3-before-half.png
[geometry]: ../test-results/court-v2/court-geometry.json
[history-upgrade]: ../test-results/court-v2/CB-T13.1.json
[platform-build]: ../test-results/court-v2/CB-T18.json
[prd-final]: ../test-results/court-v2/prd.log
[negative]: ../test-results/court-v2/CB-T19.3.json
[new-half]: ../test-results/court-v2/CB-T19.3-after-half.png
[stretch]: ../test-results/court-v2/CB-T19.3-stretched-negative.png
[a48-open]: ../test-results/court-v2/CB-T11.4-D-k-1.png
[a48-wall]: ../test-results/court-v2/CB-T11.4-P-k-2.png
[a48-drive]: ../test-results/court-v2/CB-T11.4-P-k-3.png
[exit-log]: ../test-results/court-v2/final-exits.log
[gen-log]: ../test-results/court-v2/generation-ui.log
[gen-initial]: ../test-results/court-v2/generation-first.log
[comp-log]: ../test-results/court-v2/competition.log
[court-log]: ../test-results/court-v2/court.log
[ios-summary]: verification/court-v2/ios-summary.json
[ios-portrait]: verification/court-v2/ios-half-portrait.png
[ios-landscape]: verification/court-v2/ios-full-landscape.png
[ios-runner]: ../tests/court-ios/README.md
[ios-half-log]: ../test-results/court-v2/ios/half-right-accepted.log
[ios-full-log]: ../test-results/court-v2/ios/full-left-accepted.log
[phone-player]: ../test-results/phone-orientation/final/player/phone-orientation.json
[phone-editor]: ../test-results/phone-orientation/final/court-editor.json
[phone-ai]: ../test-results/phone-orientation/final/CB-T16.json
[phone-offline]: ../test-results/phone-orientation/final/CB-T17.json
[phone-safari]: ../test-results/phone-orientation/ios/landscape-summary.json
[phone-safari-landscape]: ../test-results/phone-orientation/ios/landscape-presentation.png
[phone-safari-portrait]: ../test-results/phone-orientation/ios/portrait-only.png
[phone-exits]: ../test-results/phone-orientation/final/exit-status.log
