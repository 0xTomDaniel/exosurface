// Exo's own look: every rule its screen needs, on any host. What the host gives (its neutrals, light or dark, its small text
// size and its corners) is read once, in the first rule below; nothing else here or in document-style.ts names a host value.
// Exo canvas design tokens. Host neutrals (BB light/dark) + one accent and three
// meaning tones; colour encodes meaning only. Rounded display face for a calm,
// companionable voice; system text face for reading; tabular numerals for data.
// Orbit blue / trail teal nod to the Exomachina orbital reference (not adopted brand).
import {bundleTag} from '../src/bundle-tags';
export const exoTheme=`
/* The pencil is here too: it also shows in the host's list of surfaces, outside the canvas. */
.exo-canvas,.exo-rename{
 --exo-ink:var(--foreground,#1d2128);--exo-paper:var(--background,#fff);--exo-quiet:var(--muted-foreground,#646b78);--exo-line:var(--border,#dde1e7);
 --exo-alert:var(--destructive,#c2414f);--exo-over:var(--accent,#eceef1);--exo-over-quiet:var(--muted,#eceef1);
 --exo-small:var(--text-sm,.8125rem);--exo-small-leading:var(--text-sm--line-height,1.43);--exo-corner:calc(var(--radius,.5rem) - 2px);
}
.exo-canvas{
 --exo-accent:#3e5fd8;--exo-good:#1c8c80;--exo-caution:#b9770e;--exo-risk:#c2414f;
 --exo-accent-ink:color-mix(in oklab,var(--exo-accent) 72%,var(--exo-ink));
 --exo-wash:color-mix(in oklab,var(--exo-ink) 3.5%,var(--exo-paper));
 --exo-display:ui-rounded,"SF Pro Rounded","Nunito",system-ui,sans-serif;
 --exo-text:system-ui,-apple-system,"Segoe UI",sans-serif;
 --a2ui-color-primary:var(--exo-accent);--a2ui-color-primary-hover:color-mix(in oklab,var(--exo-accent) 86%,var(--exo-ink));--a2ui-color-on-primary:#fff;
 --a2ui-color-background:var(--exo-paper);--a2ui-color-on-background:var(--exo-ink);--a2ui-color-surface:var(--exo-paper);--a2ui-color-on-surface:var(--exo-ink);
 --a2ui-color-secondary:var(--exo-wash);--a2ui-color-secondary-hover:color-mix(in oklab,var(--exo-ink) 7%,var(--exo-paper));--a2ui-color-on-secondary:var(--exo-ink);
 --a2ui-color-border:var(--exo-line);--a2ui-color-input:var(--exo-paper);--a2ui-color-on-input:var(--exo-ink);
 --a2ui-font-family-title:var(--exo-display);--a2ui-font-size:15px;--a2ui-line-height-body:1.6;--a2ui-border-radius:8px;
 --a2ui-button-margin:0;--a2ui-button-padding:.5rem .95rem;--a2ui-button-border-radius:8px;--a2ui-button-font-weight:600;
 --a2ui-textfield-border-radius:8px;--a2ui-textfield-padding:.55rem .7rem;--a2ui-label-font-weight:550;--a2ui-label-font-size:.85rem;
 color:var(--exo-ink);font-family:var(--exo-text);font-size:15px;line-height:1.6;
}
/* Shell. Each rule says what it needs of a host's reset too (margins, box sizing, borders, a control's font and colour). */
.exo-page{display:flex;flex-direction:column;height:100%;min-height:0}
.exo-small,.exo-alert{margin:0;font-size:var(--exo-small);line-height:var(--exo-small-leading)}
.exo-alert{color:var(--exo-alert)}
.exo-before-page{margin-bottom:1rem}
.exo-after-page{margin-top:1.25rem}
.exo-failed{margin-top:1.5rem}
.exo-hint{max-width:65ch}
.exo-unsent pre{margin:0;font-size:1em;overflow:auto;white-space:pre-wrap}
.exo-topline{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;margin-bottom:.9rem}
.exo-topline h1{font-family:var(--exo-display);font-size:1rem;font-weight:650;letter-spacing:-.005em;margin:0}
.exo-topline p{margin:0;font-size:.8rem;color:var(--exo-quiet)}
.exo-title{display:flex;align-items:center;gap:.25rem;min-width:0}
.exo-title-field{box-sizing:border-box;min-width:0;margin:0;padding:.125rem .5rem;border:1px solid var(--exo-line);border-radius:var(--exo-corner);background-color:var(--exo-paper);color:inherit;font:inherit;letter-spacing:inherit}
/* The rename pencil: faint at rest, full on hover or keyboard focus. */
.exo-rename{box-sizing:border-box;flex-shrink:0;margin:0;padding:.375rem;border:0 solid var(--exo-line);border-radius:var(--exo-corner);background-color:transparent;color:var(--exo-quiet);font:inherit;opacity:.45;transition:opacity .15s}
.exo-rename svg{display:block}
.exo-renamable:hover .exo-rename,.exo-rename:hover,.exo-rename:focus,.exo-rename:focus-visible{opacity:1}
@media (hover:hover){.exo-rename:hover{background-color:var(--exo-over-quiet)}}
.exo-block{margin:0 0 1.5rem;font-size:var(--exo-small);line-height:var(--exo-small-leading)}
.exo-bubble{margin:0 0 .9rem;margin-left:auto;width:fit-content;max-width:80%;padding:.5rem .85rem;border-radius:1.1rem;background:color-mix(in oklab,var(--exo-ink) 7%,var(--exo-paper));white-space:pre-wrap;overflow-wrap:anywhere}
/* Words Exo ended a turn with are drawn as part of the page (E8): the page's own body text size and leading, not the block's small print. */
.exo-closing{font-size:var(--a2ui-font-size);line-height:var(--a2ui-line-height-body)}
[data-exo-remark-slot]>.exo-closing{margin:.35rem 0 .9rem}
.exo-closing .a2ui-text p:last-child{margin-bottom:0}
/* Exo's remark: a thin accent rule and a small "Exo" attribution, a look no page block has (no box: E8, acceptance-opening). */
.exo-remark{border-left:2px solid var(--exo-accent);padding:.05rem 0 .1rem .85rem;color:color-mix(in oklab,var(--exo-ink) 88%,var(--exo-paper))}
.exo-remark::before{content:"Exo";display:block;margin:0 0 .1rem;font-size:.7rem;line-height:1.2;letter-spacing:.06em;text-transform:uppercase;font-weight:650;color:var(--exo-accent-ink)}
/* The Exo block's activity line (E9) stays one line: a long one ends in an ellipsis instead of wrapping. */
.exo-activity{margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* While it shows, a narrow band of the quiet colour half-mixed into the page background sweeps left to right across the quiet text (gradient painted through the
   glyphs), on a fixed one-line box so a new step's text moves nothing. The gradient sits on a span sized to the text, not the
   full-width line: the band is 1/8 of the text wide; the 125% tile repeats and moves one tile a pass, so as the band leaves
   the text the next one enters. Theme colours only, so it reads in BB light and dark. */
.exo-activity{line-height:1.5;height:1.5em;color:var(--exo-quiet)}
.exo-shimmer{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:top;color:transparent;background-image:linear-gradient(90deg,var(--exo-quiet) 45%,color-mix(in oklab,var(--exo-quiet) 50%,var(--exo-paper)) 49%,color-mix(in oklab,var(--exo-quiet) 50%,var(--exo-paper)) 51%,var(--exo-quiet) 55%);background-size:125% 100%;background-repeat:repeat-x;background-position:500% 0;-webkit-background-clip:text;background-clip:text;animation:exo-shimmer 1.6s linear infinite}
@keyframes exo-shimmer{from{background-position:500% 0}to{background-position:0 0}}
.exo-status{font-size:.82rem;color:var(--exo-quiet);margin:0 0 1rem;display:flex;align-items:center;gap:.5rem}
.exo-status:empty{margin:0}
.exo-status[data-busy="true"]::before{content:"";width:.5rem;height:.5rem;border-radius:50%;background:var(--exo-accent);animation:exo-breathe 1.6s ease-in-out infinite}
.exo-shelf{display:flex;flex-wrap:wrap;gap:.35rem;align-items:center;margin:0 0 1.4rem}
/* The top area (title, page strip) is set off from the Exo block and page below by one hairline: no box, not sticky. */
.exo-top{margin-bottom:1.1rem;padding-bottom:.75rem;border-bottom-width:1px;border-bottom-style:solid;border-bottom-color:var(--exo-line)}
.exo-top .exo-topline{margin-bottom:0}
.exo-top .exo-shelf{margin:.6rem 0 0}
.exo-more{font:inherit;font-size:.8rem;border:0;background:none;color:var(--exo-quiet);cursor:pointer;padding:.3rem .3rem}
.exo-more:hover{color:var(--exo-ink)}
.exo-keep{margin:0;padding:0;border:0 solid var(--exo-line);background-color:transparent;color:inherit;font:inherit;letter-spacing:inherit}
.exo-shelf>span{font-size:.8rem;color:var(--exo-quiet);margin-right:.2rem}
.exo-pill{font:inherit;font-size:.8rem;line-height:1.2;padding:.28rem .65rem;border-radius:999px;border:1px solid var(--exo-line);background:transparent;color:var(--exo-ink);cursor:pointer;display:inline-flex;align-items:center;gap:.4rem;max-width:16rem}
.exo-pill:hover{background:var(--exo-wash)}
.exo-pill[aria-pressed="true"]{border-color:color-mix(in oklab,var(--exo-accent) 55%,var(--exo-line));color:var(--exo-accent-ink);background:color-mix(in oklab,var(--exo-accent) 8%,var(--exo-paper))}
.exo-pill .exo-dot{width:.42rem;height:.42rem;border-radius:50%;background:var(--exo-caution);flex:none}
.exo-pill span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.exo-follow{font:inherit;font-size:.8rem;border:0;background:none;color:var(--exo-accent-ink);cursor:pointer;padding:.3rem .2rem;text-decoration:underline;text-underline-offset:3px}
.exo-frame{width:100%;max-width:46rem;margin-inline:auto}
/* The input floats over the bottom of the scrolling surface in the page's column (S11); it sits last in the column, so
   the page's last lines scroll clear above it, and the content beneath it fades out from its middle down. */
.exo-canvas{box-sizing:border-box;flex:1;min-width:0;min-height:45%;overflow:auto;padding:1.5rem 2rem 0}
.exo-frame{display:flex;flex-direction:column;min-height:100%}
.exo-dock{position:sticky;bottom:0;z-index:2;margin-top:auto;padding-top:.9rem;padding-bottom:.9rem}
.exo-fade{position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;background-color:var(--exo-paper);mask-image:linear-gradient(to bottom,transparent 50%,#000)}
.exo-input{box-sizing:border-box;display:flex;align-items:flex-end;gap:.5rem;position:relative;margin:0;padding:.35rem;border-radius:.9rem;background-color:var(--exo-paper);box-shadow:0 1px 6px color-mix(in oklab,var(--exo-ink) 10%,transparent)}
.exo-input :is(textarea,button){box-sizing:border-box;margin:0;padding:.5rem .75rem;border:1px solid var(--exo-line);border-radius:var(--exo-corner);background-color:transparent;color:inherit;font:inherit;font-size:var(--exo-small);line-height:var(--exo-small-leading);letter-spacing:inherit}
.exo-input textarea{flex:1;min-width:0;resize:none}
.exo-input textarea::placeholder{color:color-mix(in oklab,currentcolor 50%,transparent);opacity:1}
@media (hover:hover){.exo-input button:hover{background-color:var(--exo-over)}}
.exo-stage-grid{display:grid;gap:2.5rem;grid-template-columns:minmax(0,1fr);align-items:start}
.exo-stage{min-width:0}
.exo-stage.exo-enter{animation:exo-enter .32s cubic-bezier(.2,.7,.2,1)}
.exo-hidden{display:none!important}
@keyframes exo-enter{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes exo-breathe{0%,100%{opacity:.35}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.exo-stage.exo-enter,.exo-status[data-busy="true"]::before,.exo-tl-now .exo-tl-mark::after{animation:none}.exo-shimmer{animation:none;background-image:none;color:var(--exo-quiet)}}
/* Basic catalog polish */
.exo-generated .a2ui-text{overflow-wrap:break-word}
/* Rows wrap instead of squashing: each item keeps a readable minimum width. */
.exo-generated ${bundleTag('a2ui-basic-row')}{flex-wrap:wrap;gap:var(--a2ui-row-gap,.9rem)}
.exo-generated ${bundleTag('a2ui-basic-row')}>:not(${bundleTag('a2ui-basic-button')}){flex:1 1 12rem;min-width:0}
.exo-generated .a2ui-text h1{font-family:var(--exo-display);font-size:1.75rem;line-height:1.15;font-weight:680;letter-spacing:-.02em;margin:0 0 .25rem;text-wrap:balance}
.exo-generated .a2ui-text h2{font-family:var(--exo-display);font-size:1.22rem;line-height:1.25;font-weight:650;letter-spacing:-.01em;margin:.9rem 0 .15rem;text-wrap:balance}
.exo-generated .a2ui-text h3,.exo-generated .a2ui-text h4{font-size:1rem;line-height:1.35;font-weight:650;margin:.5rem 0 .1rem}
.exo-generated .a2ui-text.a2ui-text-caption,.exo-generated .a2ui-text em{color:var(--exo-quiet);font-size:.86rem;font-style:normal}
.exo-generated .a2ui-text p{margin:.15rem 0 .5rem;max-width:68ch}
.exo-generated .a2ui-text strong{font-weight:650}
.exo-generated .a2ui-text ul,.exo-generated .a2ui-text ol{padding-inline-start:1.3em;margin:.2rem 0 .6rem;max-width:66ch}
.exo-generated .a2ui-text ul{list-style:disc}.exo-generated .a2ui-text ol{list-style:decimal}
.exo-generated .a2ui-text li{margin:.2rem 0;padding-inline-start:.15em}
.exo-generated .a2ui-text li::marker{color:var(--exo-quiet)}
.exo-generated .a2ui-card{margin:0;border:1px solid var(--exo-line);border-radius:12px;padding:1.05rem 1.15rem;background:var(--exo-paper);box-shadow:none}
.exo-generated .a2ui-card .a2ui-card{border:0;padding:0;background:transparent}
.exo-generated .a2ui-button{transition:background-color .15s}
.exo-generated .a2ui-button.a2ui-button-default{background:transparent;border:1px solid color-mix(in oklab,var(--exo-ink) 18%,var(--exo-paper))}
.exo-generated .a2ui-button.a2ui-button-default:hover{background:var(--exo-wash)}
.exo-generated .a2ui-button.a2ui-button-borderless{padding:.25rem 0;color:var(--exo-accent-ink);text-decoration:underline;text-underline-offset:3px;font-weight:550}
.exo-generated .a2ui-button.a2ui-button-primary{box-shadow:0 1px 0 color-mix(in oklab,var(--exo-accent) 40%,transparent);margin-top:.35rem}
.exo-generated .a2ui-button .a2ui-text{font-size:.95rem}
.exo-generated hr{border:0;border-top:1px solid var(--exo-line);margin:.75rem 0}
.exo-generated :is(input:not([type=checkbox]):not([type=range]),textarea,select){box-sizing:border-box;width:100%;border:1px solid color-mix(in oklab,var(--exo-ink) 16%,var(--exo-paper));border-radius:8px;background:var(--exo-paper);color:inherit;font:inherit;padding:.55rem .7rem}
.exo-generated textarea{min-height:5rem;resize:vertical}
.exo-generated label{font-size:.85rem;font-weight:550;color:var(--exo-ink)}
.exo-generated .a2ui-chips-group{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.35rem}
.exo-generated .a2ui-chip{font:inherit;font-size:.9rem;padding:.42rem .85rem;border-radius:999px;border:1px solid color-mix(in oklab,var(--exo-ink) 18%,var(--exo-paper));background:var(--exo-paper);color:var(--exo-ink);cursor:pointer;transition:background-color .15s,border-color .15s}
.exo-generated .a2ui-chip:hover{background:var(--exo-wash)}
.exo-generated .a2ui-chip.a2ui-chip-selected{background:color-mix(in oklab,var(--exo-accent) 12%,var(--exo-paper));border-color:var(--exo-accent);color:var(--exo-accent-ink);font-weight:600}
.exo-generated .a2ui-chip.a2ui-chip-selected::before{content:"✓ ";font-weight:700}
.exo-generated input[type=checkbox]{accent-color:var(--exo-accent);width:1.05rem;height:1.05rem}
.exo-generated input[type=range]{accent-color:var(--exo-accent);width:100%}
.exo-generated .a2ui-tab-bar{display:flex;gap:1.25rem;border-bottom:1px solid var(--exo-line);margin-bottom:.9rem;overflow-x:auto}
.exo-generated .a2ui-tab-bar button{font:inherit;font-size:.9rem;font-weight:550;background:none;border:0;border-bottom:2px solid transparent;color:var(--exo-quiet);padding:.45rem 0;margin-bottom:-1px;cursor:pointer;border-radius:0}
.exo-generated .a2ui-tab-bar button.active,.exo-generated .a2ui-tab-bar button[aria-selected="true"]{color:var(--exo-ink);border-bottom-color:var(--exo-accent)}
.exo-generated :is(button,textarea,input,select,summary,a):focus-visible{outline:2px solid var(--exo-accent);outline-offset:2px}
/* Exo visual vocabulary */
.exo-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.exo-md p{margin:.1rem 0 .4rem}.exo-md p:last-child{margin-bottom:0}.exo-md ul,.exo-md ol{padding-inline-start:1.2em;margin:.2rem 0}
.exo-md strong{font-weight:650}
.exo-callout{border-left:3px solid var(--tone);background:color-mix(in oklab,var(--tone) 7%,var(--exo-paper));border-radius:0 10px 10px 0;padding:.8rem 1rem .85rem;margin:.2rem 0}
.exo-callout-decision{--tone:var(--exo-accent)}.exo-callout-caution{--tone:var(--exo-caution)}.exo-callout-good{--tone:var(--exo-good)}.exo-callout-note{--tone:color-mix(in oklab,var(--exo-ink) 45%,var(--exo-paper))}
.exo-callout-title{font-family:var(--exo-display);font-weight:650;font-size:1.02rem;margin:0 0 .2rem;color:color-mix(in oklab,var(--tone) 70%,var(--exo-ink))}
.exo-callout-body{font-size:.98rem}
.exo-tone-accent{--tone:var(--exo-accent)}.exo-tone-good{--tone:var(--exo-good)}.exo-tone-caution{--tone:var(--exo-caution)}.exo-tone-risk{--tone:var(--exo-risk)}.exo-tone-neutral{--tone:var(--exo-quiet)}
:where(.exo-metric){--tone:var(--exo-ink)}
.exo-metric{display:grid;gap:.15rem;min-width:8rem}
.exo-metric-label{font-size:.82rem;color:var(--exo-quiet)}
.exo-metric-value{font-family:var(--exo-display);font-size:1.9rem;font-weight:650;line-height:1.1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:color-mix(in oklab,var(--tone) 75%,var(--exo-ink))}
.exo-metric-detail{font-size:.84rem;color:var(--exo-quiet)}
.exo-meter{display:block;height:6px;border-radius:99px;background:color-mix(in oklab,var(--exo-ink) 8%,var(--exo-paper));overflow:hidden;margin:.3rem 0 .1rem}
.exo-meter>span{display:block;height:100%;border-radius:99px;background:color-mix(in oklab,var(--tone) 80%,var(--exo-accent))}
.exo-metric:not([class*=exo-tone]) .exo-meter>span{background:var(--exo-accent)}
.exo-timeline{list-style:none;margin:.3rem 0;padding:0;display:grid}
.exo-timeline li{display:grid;grid-template-columns:5.2rem 1.4rem minmax(0,1fr);align-items:start;position:relative;padding-bottom:.95rem}
.exo-timeline li:last-child{padding-bottom:0}
.exo-timeline li:not(:last-child)::before{content:"";position:absolute;left:calc(5.2rem + .7rem - 1px);top:1.05rem;bottom:-.1rem;width:2px;background:var(--exo-line)}
.exo-timeline li.exo-tl-done:not(:last-child)::before{background:color-mix(in oklab,var(--exo-good) 45%,var(--exo-line))}
.exo-tl-when{font-size:.82rem;color:var(--exo-quiet);font-variant-numeric:tabular-nums;padding-top:.12rem;text-align:right;padding-right:.6rem}
.exo-tl-mark{width:.8rem;height:.8rem;border-radius:50%;margin:.32rem auto 0;border:2px solid var(--exo-line);background:var(--exo-paper);box-sizing:border-box;position:relative;z-index:1}
.exo-tl-done .exo-tl-mark{background:var(--exo-good);border-color:var(--exo-good)}
.exo-tl-next .exo-tl-mark{border-color:var(--exo-accent)}
.exo-tl-blocked .exo-tl-mark{border-color:var(--exo-risk);background:color-mix(in oklab,var(--exo-risk) 18%,var(--exo-paper))}
.exo-tl-now .exo-tl-mark{width:1rem;height:1rem;margin-top:.22rem;background:var(--exo-accent);border-color:var(--exo-accent);box-shadow:0 0 0 4px color-mix(in oklab,var(--exo-accent) 18%,transparent)}
.exo-tl-now .exo-tl-mark::after{content:"";position:absolute;inset:-6px;border-radius:50%;border:1.5px solid color-mix(in oklab,var(--exo-accent) 45%,transparent);animation:exo-orbit 2.4s ease-out 1}
@keyframes exo-orbit{from{transform:scale(.6);opacity:1}to{transform:scale(1.5);opacity:0}}
.exo-tl-body{display:grid;gap:.08rem;min-width:0}
.exo-tl-label{font-weight:560;display:flex;flex-wrap:wrap;align-items:baseline;gap:.5rem}
.exo-tl-done .exo-tl-label{color:var(--exo-quiet);font-weight:500}
.exo-tl-now .exo-tl-label{font-weight:650}
.exo-tl-state{font-size:.72rem;font-weight:600;padding:.05rem .45rem;border-radius:99px;background:var(--exo-wash);color:var(--exo-quiet)}
.exo-tl-now .exo-tl-state{background:color-mix(in oklab,var(--exo-accent) 12%,var(--exo-paper));color:var(--exo-accent-ink)}
.exo-tl-blocked .exo-tl-state{background:color-mix(in oklab,var(--exo-risk) 12%,var(--exo-paper));color:color-mix(in oklab,var(--exo-risk) 75%,var(--exo-ink))}
.exo-tl-detail{font-size:.88rem;color:var(--exo-quiet)}
.exo-table-wrap{overflow-x:auto;margin:.3rem 0}
.exo-table{border-collapse:collapse;width:100%;font-size:.92rem;font-variant-numeric:tabular-nums}
.exo-table caption{text-align:left;font-size:.84rem;color:var(--exo-quiet);padding-bottom:.4rem}
.exo-table :is(th,td){text-align:left;vertical-align:top;padding:.55rem .75rem;border-bottom:1px solid var(--exo-line)}
.exo-table thead th{font-weight:600;font-size:.84rem;color:var(--exo-quiet);border-bottom-color:color-mix(in oklab,var(--exo-ink) 22%,var(--exo-paper))}
.exo-table tbody th{font-weight:600;min-width:5rem}
.exo-table td{min-width:8.5rem}
.exo-table .exo-hl{background:color-mix(in oklab,var(--exo-accent) 7%,var(--exo-paper))}
.exo-table thead .exo-hl{color:var(--exo-accent-ink)}
.exo-table tr[class*=exo-tone] th:first-child{box-shadow:inset 3px 0 0 var(--tone)}
.exo-chart{margin:.4rem 0}
.exo-chart figcaption{font-size:.84rem;color:var(--exo-quiet);margin-bottom:.5rem}
.exo-bars{display:grid;grid-template-columns:minmax(5rem,9rem) minmax(0,1fr) auto;gap:.5rem .75rem;align-items:center}
.exo-bars>figcaption{grid-column:1/-1;margin-bottom:.1rem}
:where(.exo-bar){--tone:var(--exo-accent)}
.exo-bar{display:contents;font-size:.9rem}
.exo-bar>*{font-size:.9rem}
.exo-bar-label{overflow-wrap:anywhere;white-space:normal}
.exo-bar-track{height:.7rem;border-radius:99px;background:color-mix(in oklab,var(--exo-ink) 6%,var(--exo-paper))}
.exo-bar-track>span{display:block;height:100%;border-radius:99px;background:var(--tone);min-width:2px}
.exo-bar-value{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
.exo-bar-note{font-weight:400;color:var(--exo-quiet);margin-left:.4rem;font-size:.84rem}
.exo-line{overflow-x:auto}
.exo-line svg{width:100%;height:auto;overflow:visible}
.exo-axis{stroke:var(--exo-line)}
.exo-line-path{fill:none;stroke:var(--exo-accent);stroke-width:2.25;stroke-linejoin:round;stroke-linecap:round}
.exo-line circle{fill:var(--exo-paper);stroke:var(--exo-accent);stroke-width:2}
.exo-line g[class*=exo-tone] circle{stroke:var(--tone);fill:var(--tone)}
.exo-line-value{font-size:12px;font-weight:600;fill:var(--exo-ink);font-variant-numeric:tabular-nums}
.exo-line-label{font-size:11.5px;fill:var(--exo-quiet)}
.exo-flow{margin:.5rem 0;overflow-x:auto}
.exo-flow svg{width:100%;height:auto;overflow:visible;display:block}
.exo-edge{fill:none;stroke:color-mix(in oklab,var(--exo-ink) 28%,var(--exo-paper));stroke-width:1.5}
.exo-edge-back{stroke-dasharray:4 4}
.exo-arrowhead{fill:color-mix(in oklab,var(--exo-ink) 35%,var(--exo-paper))}
.exo-edge-label{font-size:11px;fill:var(--exo-quiet);paint-order:stroke;stroke:var(--exo-paper);stroke-width:4px}
/* A flow node grows to hold its whole text (P10): nothing clamped or hidden. Its sizes are in px: Flow (exo-components.tsx) reckons a node's height from them until the browser measures it. */
:where(.exo-node){--tone:color-mix(in oklab,var(--exo-ink) 22%,var(--exo-paper))}
.exo-node{box-sizing:border-box;height:100%;border:1.5px solid var(--tone);border-radius:10px;background:var(--exo-paper);padding:7px 10px;display:flex;flex-direction:column;justify-content:center;gap:1px;font-family:var(--exo-text);color:var(--exo-ink)}
.exo-node.exo-tone-accent{background:color-mix(in oklab,var(--exo-accent) 9%,var(--exo-paper))}
.exo-node-label{font-size:13px;font-weight:620;line-height:1.25;flex-shrink:0;overflow-wrap:anywhere}
.exo-node-detail{font-size:11.5px;line-height:1.3;color:var(--exo-quiet);flex-shrink:0;overflow-wrap:anywhere}
.exo-disclosure{border-top:1px solid var(--exo-line);border-bottom:1px solid var(--exo-line);margin:.2rem 0}
.exo-disclosure+.exo-disclosure,a2ui-react-host+a2ui-react-host>.exo-disclosure{border-top:0}
.exo-disclosure summary{cursor:pointer;list-style:none;padding:.65rem 0;display:flex;flex-wrap:wrap;align-items:baseline;gap:.3rem .75rem}
.exo-disclosure summary::-webkit-details-marker{display:none}
.exo-disclosure summary::before{content:"";width:.45rem;height:.45rem;border-right:1.5px solid var(--exo-quiet);border-bottom:1.5px solid var(--exo-quiet);transform:rotate(-45deg);transition:transform .15s;align-self:center;margin-right:.15rem}
.exo-disclosure[open] summary::before{transform:rotate(45deg)}
.exo-disclosure-title{font-weight:600}
.exo-disclosure-summary{font-size:.86rem;color:var(--exo-quiet)}
.exo-disclosure-body{padding:0 0 .9rem 1.05rem}
`;
