/* sl-actbar —— 应用级活动栏(封闭 chrome;铁律 5:同名同图标同序 terminal/clock/sliders,
   序列由组件结构保证,页面只剩 active 属性 —— 图标序列漂移此根治。
   注意:块历史图标 = clock(经典表盘,历史/时间线语义);archivebox 是「插件」语义,勿混淆) */
import { LitElement, html, css } from 'lit';

const ITEMS = [
  { id: 'terminal', icon: 'terminal' },
  { id: 'history', icon: 'clock' },
  { id: 'settings', icon: 'sliders' },
];

/**
 * 应用级活动栏(全高,贴标题栏→状态栏;与移动端 Tab Bar 同构)
 * @attr {"terminal"|"history"|"settings"} active - 当前激活项
 */
export class SlActbar extends LitElement {
  static properties = { active: { type: String, reflect: true } };
  static styles = css`
    :host{position:absolute;left:0;top:36px;bottom:28px;width:48px;background:var(--bg-elevated);
      border-right:1px solid var(--sep);display:flex;flex-direction:column;align-items:center;
      padding:8px 0;gap:4px;z-index:4}
    .item{width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;
      color:var(--ink-4)}
    .item.on{background:var(--c-tint);color:var(--c-primary)}
  `;
  constructor(){ super(); this.active = ''; }
  render(){
    return html`${ITEMS.map(it => html`
      <span class="item ${this.active === it.id ? 'on' : ''}"><sl-icon name="${it.icon}" size="20"></sl-icon></span>`)}
    `;
  }
}
customElements.define('sl-actbar', SlActbar);
