/* sl-iconbtn —— 小图标按钮(收编 .sbtn:14 页 28 处,此前从未入册的通用件) */
import { LitElement, html, css } from 'lit';

/**
 * 小图标按钮(32×32 方形热区,图标内容;无文字形态)
 * @attr {string} icon - 注册表符号名
 * @attr {number} [size=17] - 图标像素边长
 * @slot - 无 icon 属性时的内容回退
 */
export class SlIconbtn extends LitElement {
  static properties = { icon: { type: String, reflect: true }, size: { type: Number } };
  static styles = css`
    :host{width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;
      color:var(--ink-1);flex:none}
  `;
  constructor(){ super(); this.icon = ''; this.size = 17; }
  render(){
    return this.icon ? html`<sl-icon name="${this.icon}" size="${this.size ?? 17}"></sl-icon>` : html`<slot></slot>`;
  }
}
customElements.define('sl-iconbtn', SlIconbtn);
