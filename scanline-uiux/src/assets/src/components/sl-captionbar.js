/* sl-captionbar —— 窗口标题栏(封闭 chrome:应用名居左 + 控制钮 ─□✕ 右置,Win32 规范) */
import { LitElement, html, css } from 'lit';

/**
 * 窗口标题栏(封闭组件:内部结构不可定制,一致性平台保证)
 * @attr {string} title - 应用名(居左,品牌 glyph 后)
 */
export class SlCaptionbar extends LitElement {
  static properties = { title: { type: String } };
  static styles = css`
    :host{position:absolute;top:0;left:0;right:0;height:36px;display:flex;align-items:center;
      padding:0 4px 0 12px;background:var(--bg-elevated);z-index:4}
    .glyph{width:18px;height:18px;border-radius:5px;background:var(--c-brand);display:flex;
      align-items:center;justify-content:center;color:#04140A;font:700 11px var(--font-mono);flex:none}
    .name{margin-left:8px;font-size:12.5px;color:var(--ink-2)}
    .btns{margin-left:auto;display:flex;height:36px}
    .btn{width:44px;display:flex;align-items:center;justify-content:center;color:var(--ink-2);font-size:12px}
  `;
  constructor(){ super(); this.title = ''; }
  render(){
    return html`<span class="glyph">❯</span><span class="name">${this.title}</span>
      <span class="btns"><span class="btn">─</span><span class="btn">□</span><span class="btn">✕</span></span>`;
  }
}
customElements.define('sl-captionbar', SlCaptionbar);
