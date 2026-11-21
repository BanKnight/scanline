/* sl-inputzone —— 块流主表面输入区(整体收编 inputzone/bigfield/send:页面词汇最少,一致性最强。
   几何(top/left/right)与 send 尺寸是页面供给面:内联样式与 ::part(send);ghost 态文字经 ghost 属性) */
import { LitElement, html, css } from 'lit';

/**
 * 输入区(NL 大字段 + 可选发送钮;前缀饰件走 prefix 插槽,字段内容走默认插槽)
 * @attr {string} [ghost] - 行内灰字建议(ghost 态;渲染于字段内容之后)
 * @attr {boolean} [send] - 是否渲染发送钮(↑;尺寸定制经 ::part(send))
 * @slot - 字段内容(提示文字/光标 .cursor)
 * @slot [prefix] - 字段前饰件(如 NL 徽章)
 * @slot [suffix] - 字段后饰件(send 钮之前;如状态 chip)
 * @csspart field - 大字段
 * @csspart ghost - 行内建议文字
 * @csspart send - 发送钮
 */
export class SlInputzone extends LitElement {
  static properties = { ghost: { type: String }, send: { type: Boolean, reflect: true } };
  static styles = css`
    :host{position:absolute;padding:12px 14px;background:var(--bg-card);
      border-bottom:1px solid var(--sep);display:flex;align-items:flex-start;gap:10px;z-index:3}
    .field{flex:1;min-height:46px;box-sizing:border-box;border-radius:var(--r-input);
      background:var(--fill-input);padding:13px 14px;font:13.5px/1.5 var(--font-mono);color:var(--ink-1)}
    .ghost{color:var(--ink-3)}
    .send{width:28px;height:28px;border-radius:50%;background:var(--c-primary);color:var(--c-on-accent);
      display:flex;align-items:center;justify-content:center;flex:none;font-size:14px}
  `;
  constructor(){ super(); this.ghost = ''; this.send = false; }
  render(){
    return html`<slot name="prefix"></slot>
      <span class="field" part="field"><slot></slot>${this.ghost ? html`<span class="ghost" part="ghost">${this.ghost}</span>` : html``}</span>
      <slot name="suffix"></slot>
      ${this.send ? html`<span class="send" part="send">↑</span>` : html``}`;
  }
}
customElements.define('sl-inputzone', SlInputzone);
