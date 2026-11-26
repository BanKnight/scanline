/* ============================================================
   Scanline · components.js — 组件注册表(Vue 3 global,全链路无构建)
   规则:组件管结构(页面禁写骨架 markup,机检封闭词汇表 = assets/components-manifest.json),
         样式住 components.css(组件 template 复用既有类名,改样式只改那里);
   插槽(DOM 模板硬规则):具名插槽一律 <template #meta>,slot="meta" 属性在 Vue 3 不作为插槽;
   页面尾部 <script src="assets/components.js"></script> 即完成注册 + mount('#app')。
   ============================================================ */
(function () {
  /* —— 图标注册表(24 网格、圆头描边、currentColor;<14px 描边 1.6 防糊)—— */
  var ICONS = {
    'terminal':'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7.5,9.5 l3,2.5 -3,2.5"/><path d="M12.5,15 H16.5"/>',
    /* SF Symbols: archivebox —— 插件管理(箱体意象;注意:块历史图标 = clock 经典表盘,勿混淆) */
    'archivebox':'<rect x="4" y="4" width="16" height="5" rx="1.5"/><path d="M5.5,9 V17.5 a1.8,1.8 0 0 0 1.8,1.8 h9.4 a1.8,1.8 0 0 0 1.8,-1.8 V9"/><path d="M10,13.5 h4"/>',
    'sliders':'<path d="M4,8 h8 M16.5,8 h3.5"/><circle cx="14" cy="8" r="2.2"/><path d="M4,16 h3.5 M12,16 h8"/><circle cx="10" cy="16" r="2.2"/>',
    'plus':'<path d="M12,5 v14 M5,12 h14"/>',
    'sparkles':'<path fill="currentColor" stroke="none" d="M12,4.5 C12.75,9 13.5,9.75 18,10.5 C13.5,11.25 12.75,12 12,16.5 C11.25,12 10.5,11.25 6,10.5 C10.5,9.75 11.25,9 12,4.5 Z"/><path fill="currentColor" stroke="none" d="M18.6,15.2 l0.5,2.2 2.2,0.5 -2.2,0.5 -0.5,2.2 -0.5,-2.2 -2.2,-0.5 2.2,-0.5 Z"/>',
    'split':'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M12,5 v14"/>',
    'search':'<circle cx="11" cy="11" r="6"/><path d="M15.6,15.6 L20,20"/>',
    'trash':'<path d="M5,7 h14"/><path d="M9.5,7 V5.8 a1.3,1.3 0 0 1 1.3,-1.3 h2.4 a1.3,1.3 0 0 1 1.3,1.3 V7"/><path d="M7,7 l0.9,12.2 a1.5,1.5 0 0 0 1.5,1.3 h5.2 a1.5,1.5 0 0 0 1.5,-1.3 L17,7"/><path d="M10.2,10.5 v6 M13.8,10.5 v6"/>',
    /* SF Symbols: clock —— 历史/时间线(经典表盘:时针分针,杜绝误读);块历史基准图标 */
    'clock':'<circle cx="12" cy="12" r="8.5"/><path d="M12,7.2 V12 l3.4,2"/>',
    'play':'<path fill="currentColor" stroke="none" d="M9,6.5 L17.5,12 9,17.5 Z"/>',
    'photo':'<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="9.8" r="1.5"/><path d="M5,17 l4.5,-4.5 3.5,3.5 2.8,-2.8 3.2,3.2"/>',
    'doc':'<path d="M6.2,3.5 h7.3 l5,5 V19 a1.5,1.5 0 0 1 -1.5,1.5 H6.2 A1.7,1.7 0 0 1 4.5,18.8 V5.2 A1.7,1.7 0 0 1 6.2,3.5 Z"/><path d="M13.5,3.5 V8.5 h5"/>',
    'palette':'<path d="M12,3.5 a8.5,8.5 0 1 0 0,17 c1.6,0 2.2,-1 1.6,-2.2 c-0.8,-1.6 0.2,-3.3 2,-3.3 h2.4 a2.5,2.5 0 0 0 2.5,-2.5 A8.5,8.5 0 0 0 12,3.5 Z"/><circle fill="currentColor" stroke="none" cx="8.2" cy="10" r="1.3"/><circle fill="currentColor" stroke="none" cx="12" cy="7.8" r="1.3"/><circle fill="currentColor" stroke="none" cx="15.8" cy="10" r="1.3"/>',
    'keyboard':'<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M6.5,10.5 h0.01 M10,10.5 h0.01 M13.5,10.5 h0.01 M17,10.5 h0.01 M7.5,14.5 h9"/>',
    'info':'<circle cx="12" cy="12" r="8.5"/><path d="M12,11 v5"/><circle fill="currentColor" stroke="none" cx="12" cy="8" r="1.1"/>',
    'folder':'<path d="M3,17.5 v-10.5 a1.5,1.5 0 0 1 1.5,-1.5 h4.2 l2,2.4 h8.8 a1.5,1.5 0 0 1 1.5,1.5 v8 a1.5,1.5 0 0 1 -1.5,1.5 H4.5 a1.5,1.5 0 0 1 -1.5,-1.5 Z"/>',
    'tunnel':'<path d="M4,8.5 h9 M4,8.5 l3,-3 M4,8.5 l3,3"/><path d="M20,15.5 h-9 M20,15.5 l-3,-3 M20,15.5 l-3,3"/>',
    'monitor':'<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M9,20.5 h6 M12,17 v3.5"/>',
    /* SF Symbols: server.rack —— 主机库(连接资产地址簿:四类连接类会话共用,单元双排各带状态点) */
    'server':'<rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M7,7.25 h0.01 M7,16.75 h0.01"/>',
    /* SF Symbols: key —— 密钥库(弓柄齿三件套;仅密钥语义,勿挪用) */
    'key':'<circle cx="8" cy="8" r="4.5"/><path d="M11.4,11.4 L20,20"/><path d="M16,16 l2,-2 M18.8,18.8 l2,-2"/>',
    /* SF Symbols: pause —— 隧道规则暂停(两竖杠;Unicode ⏸ 不在文字符号白名单,走注册表) */
    'pause':'<path d="M9.2,6.5 V17.5 M14.8,6.5 V17.5"/>',
    /* SF Symbols: arrow.triangle.2.circlepath —— 自托管同步(双弧循环箭头;仅同步语义,勿挪用) */
    'sync':'<path d="M5.2,9.5 a7,7 0 0 1 12.6,-2.2"/><path d="M17.9,3.6 v3.8 h-3.8"/><path d="M18.8,14.5 a7,7 0 0 1 -12.6,2.2"/><path d="M6.1,20.4 v-3.8 h3.8"/>',
    /* SF Symbols: tray.and.arrow.down —— 导入(托盘+下行箭头;仅导入语义,勿挪用) */
    'import':'<path d="M12,4 v9 M8.5,9.5 L12,13 l3.5,-3.5"/><path d="M5,14 v4.5 a1.5,1.5 0 0 0 1.5,1.5 h11 a1.5,1.5 0 0 0 1.5,-1.5 V14"/>'
  };

  /* —— 应用级导航单源(铁律 5:桌面活动栏与手机 Tab Bar 同名同图标同序,只换容器)—— */
  var NAV_ITEMS = [
    { id: 'terminal', icon: 'terminal', label: '终端' },
    { id: 'hosts', icon: 'server', label: '主机库' },
    { id: 'history', icon: 'clock', label: '块历史' },
    { id: 'settings', icon: 'sliders', label: '设置' }
  ];

  var COMPS = {
    /* —— 叶子件 —— */
    'sl-icon': {
      props: { name: String, size: { type: Number, default: 20 } },
      computed: { svg: function () { return ICONS[this.name] || ''; }, sw: function () { return this.size < 14 ? 1.6 : 2; } },
      template: '<svg viewBox="0 0 24 24" :width="size" :height="size" fill="none" stroke="currentColor" :stroke-width="sw" stroke-linecap="round" stroke-linejoin="round" v-html="svg"></svg>'
    },
    'sl-chip': { template: '<span class="chip"><slot></slot></span>' },
    'sl-seg': { template: '<span class="seg"><slot></slot></span>' },
    'sl-segt': {
      props: { active: Boolean },
      template: '<span class="segt" :class="{ on: active }"><slot></slot></span>'
    },
    'sl-iconbtn': {
      props: { icon: String, size: { type: Number, default: 17 } },
      template: '<span class="sbtn"><sl-icon v-if="icon" :name="icon" :size="size"></sl-icon><slot v-else></slot></span>'
    },
    'sl-pin': {
      props: { n: { type: Number, default: 0 } },
      template: '<span class="pin">{{ n || "" }}</span>'
    },
    /* —— 封闭 chrome —— */
    'sl-captionbar': {
      props: { title: String },
      template: '<div class="captionbar"><span class="cap-glyph">❯</span><span class="cap-name">{{ title }}</span>' +
        '<span class="capbtns"><span class="capbtn">─</span><span class="capbtn">□</span><span class="capbtn">✕</span></span></div>'
    },
    'sl-actbar': {
      props: { active: String },
      data: function () { return { items: NAV_ITEMS }; },
      template: '<div class="actbar"><span v-for="it in items" :key="it.id" class="ab" :class="{ on: active === it.id }">' +
        '<sl-icon :name="it.icon" size="20"></sl-icon></span></div>'
    },
    'sl-tabbar': {
      props: { active: String },
      data: function () { return { items: NAV_ITEMS }; },
      template: '<div class="tabbar"><span v-for="it in items" :key="it.id" class="tbb" :class="{ on: active === it.id }">' +
        '<sl-icon :name="it.icon" size="22"></sl-icon><span class="tbb-l">{{ it.label }}</span></span></div>'
    },
    'sl-appbar': {
      props: { title: String },
      template: '<div class="appbar"><slot name="leading"></slot><span class="ab-title">{{ title }}</span><span class="grow"></span><slot></slot></div>'
    },
    'sl-statusbar': { template: '<div class="statusbar"><slot></slot></div>' },
    /* —— 组合件 —— */
    'sl-tabstrip': { template: '<div class="tabstrip"><slot></slot></div>' },
    'sl-wtab': {
      props: { active: Boolean, dot: Boolean, icon: String },
      template: '<span class="wtab" :class="{ on: active }"><span class="sdot" v-if="dot"></span>' +
        '<sl-icon v-if="icon" :name="icon" size="13"></sl-icon><slot></slot></span>'
    },
    'sl-block': {
      props: { status: String, title: String, cmd: String, clamp: { type: Number, default: 2 }, media: Boolean },
      template: '<div class="block">' +
        '<div class="blk-h"><span class="dot" :class="status" v-if="status"></span><span>{{ title }}</span><span class="grow"></span><slot name="meta"></slot></div>' +
        '<div class="blk-cmd" v-if="cmd">{{ cmd }}</div>' +
        '<div class="blk-out" :class="{ media: media }" :style="{ WebkitLineClamp: clamp }"><slot></slot></div>' +
        '<div class="blk-actions" v-if="$slots.actions"><slot name="actions"></slot></div>' +
        '</div>'
    },
    'sl-inputzone': {
      props: { ghost: String, send: Boolean },
      template: '<div class="inputzone"><slot name="prefix"></slot>' +
        '<span class="bigfield"><slot></slot><span class="ghost" v-if="ghost">{{ ghost }}</span></span>' +
        '<slot name="suffix"></slot><span class="send" v-if="send">↑</span></div>'
    },
    'sl-rail': { template: '<div class="rail"><slot></slot></div>' },
    'sl-railrow': {
      props: { icon: String, active: Boolean },
      template: '<div class="railrow" :class="{ on: active }"><sl-icon v-if="icon" :name="icon" size="16"></sl-icon><slot></slot></div>'
    },
    'sl-notes': {
      props: { title: String, wide: Boolean },
      template: '<div class="panel" :class="{ wide: wide }"><h4>{{ title }}</h4><ol class="notes-list"><slot></slot></ol></div>'
    }
  };

  function boot() {
    var mountEl = document.getElementById('app');
    if (!mountEl) { console.warn('[components] 未找到 #app 容器'); return; }
    /* whitespace preserve:多行块输出(pre-wrap)依赖模板内的真实换行;condense 会把换行压掉。
       配套纪律:块内容一行连写(顶格),避免 preserve 把源码缩进带进渲染。 */
    var app = Vue.createApp({ compilerOptions: { whitespace: 'preserve' } });
    Object.keys(COMPS).forEach(function (n) { app.component(n, COMPS[n]); });
    app.mount(mountEl);
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); }
  else { boot(); }
})();
