/* sl-block —— 命令块(终端 inline 与块历史共用同一单源;铁律 3。
   恒深终端面经 --sl-block-* 自定义属性重映射,.termsurface 只做 token remap) */
import { LitElement, html, css } from 'lit';

/**
 * 命令块(状态点头部 + 命令行 + 输出;输出走默认插槽,头部右侧信息走 meta 插槽)
 * @attr {"ok"|"err"|"run"} [status] - 状态点(绿/红/黄;缺省无点)
 * @attr {string} [title] - 头部短标题
 * @attr {string} [cmd] - 命令行全文
 * @attr {number} [clamp=2] - 输出最大行数(块流内建议 4)
 * @slot - 输出文本(pre-wrap)
 * @slot [meta] - 头部右侧元信息(时长/状态说明)
 * @slot [actions] - 块内快捷动作行(输出区下方;内容为 sl-chip)
 * @cssprop {<color>} --sl-block-bg - 块底
 * @cssprop {<color>} --sl-block-sep - 块描边
 * @cssprop {<color>} --sl-block-hd-bg - 头部底
 * @cssprop {<color>} --sl-block-hd-sep - 头部分隔线
 * @cssprop {<color>} --sl-block-hd-ink - 头部文字
 * @cssprop {<color>} --sl-block-cmd-ink - 命令文字
 * @cssprop {<color>} --sl-block-out-ink - 输出文字
 * @csspart header - 头部
 * @csspart cmd - 命令行
 * @csspart output - 输出区
 */
export class SlBlock extends LitElement {
  static properties = {
    status: { type: String, reflect: true },
    title: { type: String },
    cmd: { type: String },
    clamp: { type: Number },
  };
  /** 默认 slot 是否有有效内容(纯空白不算)——空输出不渲染 .out(对齐原版无 blk-out 的块) */
  _hasOut = true;
  _onOutSlot(e){
    const nodes = e.target.assignedNodes({ flatten: true });
    const has = nodes.some(n =>
      n.nodeType === Node.TEXT_NODE ? (n.textContent ?? '').trim() !== '' : true);
    if (has !== this._hasOut) { this._hasOut = has; this.requestUpdate(); }
  }
  static styles = css`
    :host{display:block;margin:6px 10px;border:1px solid var(--sl-block-sep,var(--sep));
      border-radius:var(--r-block);background:var(--sl-block-bg,var(--bg-card));overflow:hidden}
    .hd{display:flex;align-items:center;gap:8px;padding:6px 10px;
      background:var(--sl-block-hd-bg,var(--bg-elevated));
      border-bottom:1px solid var(--sl-block-hd-sep,var(--sep-row));
      font:600 12px var(--font-mono);color:var(--sl-block-hd-ink,var(--ink-1))}
    .dot{width:8px;height:8px;border-radius:50%;flex:none}
    .dot.ok{background:var(--c-success)}
    .dot.err{background:var(--c-danger)}
    .dot.run{background:var(--c-warning)}
    .grow{flex:1}
    .cmd{padding:6px 10px;font:12px/1.5 var(--font-mono);color:var(--sl-block-cmd-ink,var(--ink-1));
      word-break:break-all}
    .out{padding:2px 10px 7px;font:12px/1.55 var(--font-mono);color:var(--sl-block-out-ink,var(--ink-2));
      white-space:pre-wrap;word-break:break-word;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
    ::slotted([slot="actions"]){display:flex;gap:8px;padding:2px 10px 8px;flex-wrap:wrap;align-items:center}
  `;
  constructor(){ super(); this.status = ''; this.title = ''; this.cmd = ''; this.clamp = 2; }
  render(){
    return html`
      <div class="hd" part="header">
        ${this.status ? html`<span class="dot ${this.status}"></span>` : html``}
        <span>${this.title}</span><span class="grow"></span><slot name="meta"></slot>
      </div>
      ${this.cmd ? html`<div class="cmd" part="cmd">${this.cmd}</div>` : html``}
      ${this._hasOut
        ? html`<div class="out" part="output" style="-webkit-line-clamp:${this.clamp ?? 2}"><slot @slotchange=${this._onOutSlot}></slot></div>`
        : html`<slot style="display:none" @slotchange=${this._onOutSlot}></slot>`}
      <slot name="actions"></slot>
    `;
  }
}
customElements.define('sl-block', SlBlock);
