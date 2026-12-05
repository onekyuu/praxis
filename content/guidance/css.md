# CSS

适用于手写 CSS，以及 CSS Modules 或预处理器中最终生成 CSS 的规则。手写 CSS 的风格依据为 [Google HTML/CSS Style Guide 的 CSS 部分](https://google.github.io/styleguide/htmlcssguide.html#CSS)（2026-12-05 核对）。先查目标目录的样式入口、命名约定和生效的工具配置。普通 CSS 的缩进、引号与换行按 [W03](writing.md#w03) 确定。使用 Tailwind CSS 的项目按 [CSS06](#css06) 核对工具类。以下各节中的本地核实方法由 Praxis 提供。

### CSS01

**类名与选择器（默认值）。** 手写业务类用简短、能说明用途的名称，多词用连字符分隔。例如，表示待审状态的徽标可命名为 `.review-status`，换色后名称仍然成立。项目已有 CSS Modules 导出约定或工具类命名体系时，沿用该约定。跨站嵌入的样式若可能与宿主重名，可沿用组件命名空间。[Google 类名](https://google.github.io/styleguide/htmlcssguide.html#ID_and_Class_Naming) · [Google 前缀](https://google.github.io/styleguide/htmlcssguide.html#Prefixes)

组件样式优先使用类选择器。若 `.review-status` 已能选中预期元素，省去标签或祖先限定。若只有打印区域中的徽标需要改变，保留表达该范围的条件。改名时连同模板、动态类名和脚本中的使用处一起核对。表单标签和锚点依赖的 HTML `id` 继续保留。[Google 类型选择器](https://google.github.io/styleguide/htmlcssguide.html#Type_Selectors) · [Google ID 选择器](https://google.github.io/styleguide/htmlcssguide.html#ID_Selectors)

### CSS02

**样式覆盖与影响范围（条件性）。** Google 建议避免用 `!important` 解决普通样式冲突。写入或审查覆盖规则时，先定位目标元素、交互状态和竞争同一属性的声明，检查样式入口、级联层、选择器优先级及声明顺序。若第三方声明确实需要用 `!important` 覆盖，指出该声明及普通覆盖失效的原因，并将例外限定在受影响的组件和属性。[Google 重要声明](https://google.github.io/styleguide/htmlcssguide.html#Important_Declarations)

更改共享选择器时，查它还匹配哪些元素。更改主题变量时，沿实际 DOM 核对定义、继承或局部覆盖以及 `var()` 的使用处。例如，弹层挂载在页面容器外时，应检查它能否取得页面容器上定义的变量。能运行页面时，在相应状态下查看命中的规则和计算值。只读源码审查时，列出已追踪的渲染路径和仍待验证的显示结果。样式的文件归属见 [B02](frontend.md#b02)，焦点与布局分别见 [B04](frontend.md#b04)、[B05](frontend.md#b05)。

### CSS03

**属性简写与值（默认值）。** 一组子属性需要一起设置时采用简写。只改背景色而要保留已有背景图时，用 `background-color`。改成 `background` 会同时重置背景图。合并声明前，对照该元素从其他规则取得的子属性值。[Google 属性简写](https://google.github.io/styleguide/htmlcssguide.html#Shorthand_Properties)

绝对值小于 1 的小数保留前导零，如 `0.75rem`。零值可在语法和含义均保持时省略单位，如 `padding: 0`。时间值仍需单位，如 `transition-duration: 0s`。选用十六进制颜色时，可将 `#aabbcc` 等价简写为 `#abc`。目标项目已有语义颜色变量时按 [B01](frontend.md#b01) 复用。[Google 零值与单位](https://google.github.io/styleguide/htmlcssguide.html#0_and_Units) · [Google 前导零](https://google.github.io/styleguide/htmlcssguide.html#Leading_0s) · [Google 十六进制颜色](https://google.github.io/styleguide/htmlcssguide.html#Hexadecimal_Notation)

### CSS04

**声明顺序与兼容回退（条件性）。** 声明顺序沿用项目约定。Google 将字母排序列为可选写法，适合彼此独立的声明。调整顺序前，保留简写与子属性的覆盖关系，以及面向目标浏览器的回退顺序。例如先写 `height: 100vh`，再写 `height: 100dvh`，支持后者的浏览器会采用动态视口高度。若交换两行，旧值会覆盖新值。[Google 声明顺序](https://google.github.io/styleguide/htmlcssguide.html#Declaration_Order)

优先使用目标浏览器能解析的有效 CSS。遇到兼容问题，先核对目标浏览器、所用语法及构建后的声明，再决定是否需要局部回退。预处理器语法按项目编译后的 CSS 核实。审查兼容例外时，指出哪个目标环境需要它以及该环境会采用哪个值。[Google CSS 有效性](https://google.github.io/styleguide/htmlcssguide.html#CSS_Validity) · [Google 兼容性处理](https://google.github.io/styleguide/htmlcssguide.html#Hacks)

### CSS05

**样式文件拆分（条件性）。** Praxis 按规则的使用位置和变化原因判断文件边界。例如，全局样式表中的 `.person-cell` 若只由人员页渲染，且随人员列表布局调整，就适合移到该页已有的样式文件。多个页面使用同一个表格组件时，表格自身的规则随组件维护，跨组件共用的主题变量归主题入口。具体落点沿用项目的样式组织方式。[样式归属 B02](frontend.md#b02) · [文件职责 L01](modules.md#l01)

同一组件的基础样式、交互状态和窄屏覆盖若通常一起修改，保留在同一文件更容易核对。文件变长时，先找能独立维护或需要独立加载的一组规则。职责仍集中时，可以用分段注释帮助定位。Google 将分段注释列为可选做法，拆文件的判断属于 Praxis。[Google 分段注释](https://google.github.io/styleguide/htmlcssguide.html#Section_Comments) · [文件长度与拆分收益 L09](modules.md#l09)

移动后从样式入口或路由导入追到新文件，核对相对 `url()` 的资源路径、原有 `@media` 条件、`@layer` 归属及加载顺序。普通 CSS 即使移到页面目录，选择器仍可能匹配其他页面。对照移动前后的目标元素和其他匹配元素，按 [CSS02](#css02) 核实覆盖结果。

### CSS06

**Tailwind CSS 工具类的生成与冲突（正确性）。** Tailwind 按文本扫描类名。颜色或状态来自有限选项时，把每个选项映射到完整工具类，例如 `active ? 'bg-green-600' : 'bg-gray-600'`。拼接 `bg-${color}-600` 时，构建器可能无法发现最终类名。核对项目锁定版本及组件所在目录是否纳入扫描，尤其是共享包中的模板。v3 查看 `content` 路径，v4 查看自动检测范围和显式注册的来源。项目若已显式生成所需类，按构建产物核实。[v3 内容配置](https://v3.tailwindcss.com/docs/content-configuration) · [Tailwind 类名检测](https://tailwindcss.com/docs/detecting-classes-in-source-files)

同一条件下，代表互斥模式的工具类由分支择一输出，例如 `compact ? 'flex' : 'grid'`。若两者都进入 DOM，生效的 `display` 值由生成样式的级联决定，调换元素上两个类名的顺序也不会改变结果。`grid md:flex` 则表达不同断点下的布局。审查时沿合并逻辑核对最终类名，再到对应视口或状态检查实际生效的声明。[Tailwind 工具类冲突](https://tailwindcss.com/docs/styling-with-utility-classes#conflicting-utility-classes)
