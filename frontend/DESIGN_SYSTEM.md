# Rehab-SCRM 设计系统规范

> 本文档记录了前端项目的设计规范，包括字体、间距、动画、颜色等使用标准。

## 🎨 设计理念

采用 **Claude 极简美学**（Claude minimalist aesthetic）：

- **通过克制来展现自信** (confidence through restraint)
- 轻量的视觉层级
- 精确的留白与间距
- 自然流畅的过渡动画

---

## 📝 字体规范 (Typography)

### 字重 (Font Weights)

| 使用场景     | 类名              | CSS 值 | 说明                                |
| ------------ | ----------------- | ------ | ----------------------------------- |
| **页面标题** | `font-light`      | `300`  | 大标题（h1），追求轻盈感            |
| **区块标题** | `font-medium`     | `500`  | 卡片标题、SectionHeader，需要结构感 |
| **正文内容** | `font-normal`     | `400`  | 默认文本                            |
| **强调文本** | `font-semibold`   | `600`  | 按钮文字、表格表头                  |
| **数据展示** | `font-extralight` | `200`  | MetricCard 大数字                   |

### 字号 (Font Sizes)

```typescript
// Tailwind 配置
fontSize: {
  xs: '0.75rem',      // 12px - 辅助信息、标签
  sm: '0.875rem',     // 14px - 次要文本
  base: '1rem',       // 16px - 正文
  lg: '1.125rem',     // 18px
  xl: '1.25rem',      // 20px
  '2xl': '1.5rem',    // 24px - 页面标题
}
```

### 行高 (Line Heights)

- **紧凑布局**: `leading-tight` (1.25) - 用于标题
- **常规文本**: `leading-normal` (1.5) - 默认
- **宽松阅读**: `leading-relaxed` (1.625) - 用于长文本

---

## 📐 间距规范 (Spacing)

### 垂直间距 (Vertical Spacing)

| 场景       | 类名           | 值                | 说明                     |
| ---------- | -------------- | ----------------- | ------------------------ |
| 标题到描述 | `mt-1`         | `0.25rem` (4px)   | 紧密关联的文本           |
| 区块内间距 | `mt-3`         | `0.75rem` (12px)  | 组内元素                 |
| 区块之间   | `space-y-6`    | `1.5rem` (24px)   | 页面主要区块             |
| 卡片内边距 | `p-6` / `p-12` | `1.5rem` / `3rem` | 见下方 Card Padding 规范 |

### Card Padding 规范

**设置/管理类页面**: `p-6` (24px)

- SettingsView
- UsersView
- AnalyticsView (图表卡片)
- CustomersView (表格容器用 `p-4`)

**内容展示页面**: `p-12` (48px)

- DashboardView (工作台卡片)
- CustomerDetailView (客户详情)
- 需要呼吸感的大块内容区域

**MetricCard 内部**: `p-10` (40px)

- 数据卡片专用，保持独特性

---

## 🎬 动画与过渡 (Animations & Transitions)

### 过渡时长 (Durations)

```typescript
// tailwind.config.ts
transitionDuration: {
  fast: '150ms',     // 微交互：按钮按压、hover
  normal: '200ms',   // 标准过渡：颜色、边框
  slow: '300ms',     // 长过渡：布局变化
}
```

### 缓动函数 (Easing)

```typescript
transitionTimingFunction: {
  'ease-spring': 'cubic-bezier(0.34, 1.56, 0.64, 1)',  // 弹簧效果
}
```

- **默认**: `ease` - 通用场景
- **弹簧**: `ease-spring` - Switch、按钮按压等需要弹性的交互
- **线性**: `linear` - 匀速动画（少用）

### 过渡属性 (Transition Properties)

| 场景          | 类名                   | 说明                                 |
| ------------- | ---------------------- | ------------------------------------ |
| **颜色变化**  | `transition-colors`    | 最安全，不会触发布局抖动             |
| **位移/缩放** | `transition-transform` | 按钮按压、悬浮效果                   |
| **多属性**    | `transition-all`       | 需要多个属性同时变化时使用，谨慎使用 |

**原则**：优先使用 `transition-colors`，避免不必要的 `transition-all`。

### 自定义动画

```typescript
// tailwind.config.ts
keyframes: {
  'fade-in-up': {
    '0%': { opacity: '0', transform: 'translateY(10px)' },
    '100%': { opacity: '1', transform: 'translateY(0)' }
  },
  'scale-in': {
    '0%': { transform: 'scale(0)' },
    '100%': { transform: 'scale(1)' }
  },
  'shake': {
    '0%, 100%': { transform: 'translateX(0)' },
    '10%, 30%, 50%, 70%, 90%': { transform: 'translateX(-4px)' },
    '20%, 40%, 60%, 80%': { transform: 'translateX(4px)' }
  }
}
```

**使用场景**：

- `animate-fade-in-up`: 列表项入场、EmptyState
- `animate-scale-in`: Checkbox 勾选动画
- `animate-shake`: Input 错误提示
- `animate-pulse`: 注意力吸引（前 3 个动态点）

### Staggered Animations (错开动画)

```vue
<!-- 方法 1: CSS delay -->
<li
  v-for="(item, index) in items"
  :key="item.id"
  class="animate-fade-in-up"
  :style="{ animationDelay: index * 60 + 'ms' }"
/>

<!-- 方法 2: Transition delay -->
<li :style="{ transitionDelay: index * 50 + 'ms' }" />
```

**推荐间隔**：

- 列表项入场: 50-60ms
- 卡片网格: 100ms
- 设置项重置: 30ms (快速级联效果)

---

## 🖱️ 交互反馈 (Interaction Patterns)

### Hover 状态

**统一的 4 层反馈**：

1. **背景变化**: `hover:bg-muted/40`
2. **阴影**: `hover:shadow-sm`
3. **边框**: `hover:border-muted-foreground/20`
4. **（可选）位移**: `hover:translate-x-1`

```vue
<!-- 示例：DashboardView 任务列表 -->
<li class="
  border border-border
  transition-all duration-fast
  hover:bg-muted/40
  hover:shadow-sm
  hover:border-muted-foreground/20
">
```

### Active 状态 (按压反馈)

| 元素类型      | 缩放比例               | 说明                 |
| ------------- | ---------------------- | -------------------- |
| 按钮 (Button) | `active:scale-[0.97]`  | 标准按钮 + 1px 下移  |
| 小按钮        | `active:scale-95`      | 图标按钮、过滤按钮   |
| 次要操作按钮  | `active:scale-98`      | 更轻微的按压感       |
| 卡片          | `active:scale-[0.998]` | 可点击卡片的微妙反馈 |

### Focus 状态 (键盘焦点)

**标准 focus ring**：

```css
focus-visible:outline-none
focus-visible:ring-2
focus-visible:ring-ring
focus-visible:ring-offset-2
```

**小元素变体** (Checkbox, Switch):

```css
focus-visible: ring-offset-1; /* 更小的偏移 */
```

**应用范围**：

- 所有可交互按钮
- 可点击的列表项 (需配合 `tabindex="0"` 和 `role="button"`)
- 表单输入框
- Interactive Pill (需配合 `tabindex="0"`)

---

## 🎨 颜色系统 (Color System)

### 品牌色 (Brand Colors)

```css
--brand: 200 100% 50%; /* 主品牌色 */
--brand-soft: 200 100% 96%; /* 柔和背景 */
```

### 语义色 (Semantic Colors)

```css
--ok: 142 76% 36%; /* 成功/低风险 - 绿色 */
--warn: 38 92% 50%; /* 警告/中风险 - 黄色 */
--danger: 0 84% 60%; /* 危险/高风险 - 红色 */
```

### 中性色 (Neutral Colors)

```css
--background: 0 0% 100%; /* 页面背景 */
--foreground: 222 47% 11%; /* 主文本 */
--muted: 210 40% 96%; /* 柔和背景 */
--muted-foreground: 215 16% 47%; /* 次要文本 */
--border: 214 32% 91%; /* 边框 */
```

### Tone 映射

组件（如 Pill、Badge）使用的 tone 值：

```typescript
tone: "slate" | "cyan" | "emerald" | "amber" | "rose" | "violet" | "ok" | "warn" | "danger";
```

---

## ♿ 无障碍 (Accessibility)

### ARIA 属性

- **图标按钮**: 必须有 `aria-label`
- **装饰性图标**: 添加 `aria-hidden="true"`
- **对话框**: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`
- **导航**: `role="navigation"`, `aria-label`
- **状态**: `role="status"` (Spinner), `role="alert"` (ErrorBoundary)

### 键盘导航

可点击的非按钮元素需要：

```vue
<li
  tabindex="0"
  role="button"
  @click="handler"
  @keydown.enter="handler"
  @keydown.space.prevent="handler"
>
```

### Focus Trap

对话框和侧边栏需要实现 focus trap，防止焦点逃逸到背景层。

---

## 📱 响应式断点 (Responsive Breakpoints)

```typescript
// tailwind.config.ts
screens: {
  sm: '640px',   // 小屏幕 - 平板竖屏
  md: '768px',   // 中屏幕 - 平板横屏
  lg: '1024px',  // 大屏幕 - 笔记本
  xl: '1280px',  // 超大屏 - 桌面显示器
}
```

### 常见模式

```vue
<!-- 表单：移动端单列，平板+ 双列 -->
<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">

<!-- 卡片网格：移动单列，平板+ 双列 -->
<div class="grid gap-4 md:grid-cols-2">

<!-- 侧边栏布局 -->
<div class="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
```

---

## 📦 组件使用指南

### Card

```vue
<Card class="p-6">           <!-- 设置类页面 -->
<Card class="p-12">          <!-- 内容展示页面 -->
<Card hover>                 <!-- 添加 hover 效果 -->
<Card interactive>           <!-- 可点击状态 -->
```

### Button

```vue
<Button variant="brand">     <!-- 主要操作 -->
<Button variant="outline">   <!-- 次要操作 -->
<Button variant="ghost">     <!-- 轻量操作 -->
<Button variant="destructive"> <!-- 危险操作 -->
<Button size="sm">           <!-- 小尺寸 -->
```

### Pill

```vue
<Pill tone="ok">            <!-- 成功状态 -->
<Pill tone="danger">        <!-- 危险状态 -->
<Pill interactive>          <!-- 可点击徽章，自动添加 hover + focus -->
```

### TransitionGroup

```vue
<TransitionGroup name="task-list" tag="div" class="grid gap-4" appear>
  <Card v-for="item in items" :key="item.id" />
</TransitionGroup>

<style scoped>
.task-list-move,
.task-list-enter-active,
.task-list-leave-active {
  transition: all 0.3s ease;
}
.task-list-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.task-list-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
.task-list-leave-active {
  position: absolute;
}
</style>
```

---

## ✅ 最佳实践

### DO ✅

- 使用 `transition-colors` 而非 `transition-all`（除非真的需要多属性过渡）
- 给所有交互元素添加 hover、active、focus-visible 状态
- 列表动画使用 staggered delay
- 按钮使用 `active:scale-*` 提供按压反馈
- 保持字体权重一致：标题用 `font-light`，区块用 `font-medium`

### DON'T ❌

- 不要滥用 `transition-all`，会导致意外的布局抖动
- 不要在 Card 组件上混用不同的 padding 值
- 不要忘记给纯图标按钮添加 `aria-label`
- 不要在列表项一次性渲染时省略 stagger 动画
- 不要在可点击元素上省略 focus-visible 状态

---

## 📚 参考资源

- [Tailwind CSS 官方文档](https://tailwindcss.com)
- [WCAG 2.1 无障碍指南](https://www.w3.org/WAI/WCAG21/quickref/)
- [Vue Transition & TransitionGroup](https://vuejs.org/guide/built-ins/transition.html)

---

**最后更新**: 2026-06-04
**维护者**: 前端团队
