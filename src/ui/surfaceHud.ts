import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import type { InputManager } from '../input/inputManager';
import { OBJECTIVES, type PlaceResult } from '../surface/baseSim';
import { MODULE_ORDER, MODULES, type ModuleKind } from '../surface/modules';
import { EQUIPMENT, type EquipmentKind, type SurfaceSim } from '../surface/surfaceSim';
import { hintBar, keyBadge } from './keyLabels';
import { button, el, setText, toggleClass, capturePointer } from './dom';
import { formatMet } from './format';
import { Joystick } from './interiorHud';

export interface SurfaceHudCallbacks {
  onPause: () => void;
  onSelectModule: (kind: ModuleKind) => void;
  onConfirmBuild: () => void;
  onCancelBuild: () => void;
  onRotate: () => void;
  onDeploy: (kind: EquipmentKind) => void;
}

export interface SurfaceHudState {
  surface: SurfaceSim;
  met: number;
  placing: { kind: ModuleKind; result: PlaceResult } | null;
  fps: string | null;
}

type Drawer = 'build' | 'equipment' | 'status' | null;

const COMPASS = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
const COMPASS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * EVA HUD: helmet visor overlay, suit O₂, temperature (sun/shade), distance to the ship,
 * compass, context action, and the build / equipment / base-status drawers.
 */
export class SurfaceHud {
  readonly root: HTMLElement;
  private readonly visor = el('div', { class: 'visor' });
  private readonly o2Fill = el('i');
  private readonly o2Text = el('span', { class: 'value num' });
  private readonly temp = el('span', { class: 'value num' });
  private readonly sun = el('span', { class: 'label' });
  private readonly dist = el('span', { class: 'value num' });
  private readonly met = el('div', { class: 'label num' });
  private readonly samples = el('div', { class: 'label' });
  private readonly compass = el('div', { class: 'compass-strip' });
  private readonly compassMarks: { node: HTMLElement; deg: number }[] = [];
  private readonly shipMark = el('b', { class: 'ship-mark', text: '▼' });
  private readonly objectives = el('div', { class: 'box objectives' });
  private readonly objRows: HTMLElement[] = [];
  private readonly centre = el('div', { class: 'eva-centre' });
  private readonly centreText = el('div', { class: 'eva-centre-text' });
  private readonly centreBar = el('i');
  private readonly interactBtn: HTMLButtonElement;
  private readonly interactLabel = el('span');
  private readonly drawer = el('div', { class: 'panel eva-drawer hidden' });
  private readonly placeBar = el('div', { class: 'box place-bar hidden' });
  private readonly placeName = el('b');
  private readonly placeReason = el('div', { class: 'label' });
  private readonly confirmBtn: HTMLButtonElement;
  private readonly warnings = el('div', { class: 'ialerts' });
  private readonly fpsEl = el('div', { class: 'fps num' });
  private drawerKind: Drawer = null;
  private drawerTimer = 0;
  private readonly moduleButtons = new Map<ModuleKind, HTMLButtonElement>();
  private readonly equipButtons = new Map<EquipmentKind, HTMLButtonElement>();
  private readonly statusBody = el('div', { class: 'status-body' });

  constructor(
    input: InputManager,
    private readonly cb: SurfaceHudCallbacks,
  ) {
    const joy = new Joystick(input);
    this.interactBtn = button('', () => input.trigger('interact'), 'interact-btn hidden');
    this.interactBtn.append(el('b', { text: t('eva.interact') }), this.interactLabel);
    keyBadge(this.interactBtn, 'eva', 'interact');
    const lope = keyBadge(button(t('eva.lope'), () => undefined, 'lope'), 'eva', 'lope');
    const release = () => input.setTouchUp(0);
    lope.addEventListener('pointerdown', (e) => {
      capturePointer(lope, e.pointerId);
      input.setTouchUp(1);
    });
    lope.addEventListener('pointerup', release);
    lope.addEventListener('pointercancel', release);
    lope.addEventListener('lostpointercapture', release);
    this.confirmBtn = keyBadge(button(t('build.confirm'), () => cb.onConfirmBuild(), 'primary'), 'eva', 'interact');
    this.placeBar.append(
      el('div', {}, [this.placeName, this.placeReason]),
      el('div', { class: 'row' }, [keyBadge(button(t('build.rotate'), () => cb.onRotate()), 'eva', 'rotate'), keyBadge(button(t('build.cancel'), () => cb.onCancelBuild()), 'eva', 'cancel'), this.confirmBtn]),
    );
    for (let d = 0; d < 360; d += 15) {
      const label = d % 45 === 0 ? COMPASS[d / 45]! : '·';
      const node = el('span', { text: label, class: d % 90 === 0 ? 'major' : '' });
      this.compass.append(node);
      this.compassMarks.push({ node, deg: d });
    }
    this.compass.append(this.shipMark);
    for (const id of OBJECTIVES) {
      const r = el('div', { class: 'obj', text: t(`objective.${id}` as TranslationKey) });
      this.objRows.push(r);
      this.objectives.append(r);
    }
    const pauseBtn = button('II', () => cb.onPause(), 'pause-btn');
    pauseBtn.setAttribute('aria-label', t('control.pause'));
    this.centre.append(this.centreText, el('div', { class: 'bar' }, [this.centreBar]));

    this.root = el('div', { class: 'hud eva-hud' }, [
      this.visor,
      el('div', { class: 'tl' }, [
        el('div', { class: 'box suit' }, [
          el('div', { class: 'label', text: t('eva.o2') }),
          el('div', {}, [this.o2Text, el('span', { class: 'unit', text: '%' })]),
          el('div', { class: 'bar o2' }, [this.o2Fill]),
        ]),
        el('div', { class: 'box' }, [el('div', { class: 'label', text: t('eva.temp') }), el('div', {}, [this.temp, el('span', { class: 'unit', text: '°C' })]), this.sun]),
        el('div', { class: 'box' }, [el('div', { class: 'label', text: t('eva.ship') }), el('div', {}, [this.dist, el('span', { class: 'unit', text: 'm' })]), this.samples, this.met]),
      ]),
      this.compass,
      el('div', { class: 'eva-tr' }, [this.objectives]),
      pauseBtn,
      el('div', { class: 'crosshair' }),
      this.centre,
      this.warnings,
      joy.root,
      el('div', { class: 'iactions' }, [
        this.interactBtn,
        el('div', { class: 'row' }, [
          keyBadge(button(t('eva.build'), () => input.trigger('build')), 'eva', 'build'),
          keyBadge(button(t('eva.equipment'), () => input.trigger('equipment')), 'eva', 'equipment'),
          keyBadge(button(t('eva.status'), () => input.trigger('status')), 'eva', 'status'),
        ]),
        el('div', { class: 'row' }, [lope, keyBadge(button(t('eva.jump'), () => input.trigger('jump'), 'jump'), 'eva', 'jump')]),
      ]),
      this.drawer,
      this.placeBar,
      hintBar('eva'),
      this.fpsEl,
    ]);
  }

  get openDrawer(): Drawer {
    return this.drawerKind;
  }

  toggleDrawer(kind: Exclude<Drawer, null>, s: SurfaceSim): void {
    if (this.drawerKind === kind) {
      this.closeDrawer();
      return;
    }
    this.drawerKind = kind;
    this.drawer.replaceChildren();
    this.moduleButtons.clear();
    this.equipButtons.clear();
    const close = button('×', () => this.closeDrawer(), 'small close');
    if (kind === 'build') {
      const list = el('div', { class: 'module-list' });
      for (const k of MODULE_ORDER) {
        const d = MODULES[k];
        const b = button('', () => {
          this.closeDrawer();
          this.cb.onSelectModule(k);
        }, 'module-btn');
        const req = d.requires.length ? t('build.requires', { list: d.requires.map((r) => t(`module.${r}` as TranslationKey)).join(', ') }) : '';
        b.append(
          el('b', { text: t(`module.${k}` as TranslationKey) }),
          el('span', { class: 'num', text: t('build.cost', { r: d.cost.regolith, m: d.cost.metal, w: d.cost.water }) }),
          el('span', {
            class: 'num dim',
            text: t('build.meta', { e: d.energy, s: d.buildTime, p: `${d.power > 0 ? '+' : ''}${d.power}` }),
          }),
          el('span', { class: 'dim', text: req }),
        );
        this.moduleButtons.set(k, b);
        list.append(b);
      }
      this.drawer.append(el('div', { class: 'drawer-head' }, [el('h2', { text: t('build.title') }), close]), list);
    } else if (kind === 'equipment') {
      const list = el('div', { class: 'module-list' });
      for (const k of EQUIPMENT) {
        const b = button('', () => this.cb.onDeploy(k), 'module-btn');
        b.append(el('b', { text: t(`equipment.${k}` as TranslationKey) }), el('span', { class: 'dim' }));
        this.equipButtons.set(k, b);
        list.append(b);
      }
      this.drawer.append(el('div', { class: 'drawer-head' }, [el('h2', { text: t('equipment.title') }), close]), list);
    } else {
      this.drawer.append(el('div', { class: 'drawer-head' }, [el('h2', { text: t('status.title') }), close]), this.statusBody);
    }
    toggleClass(this.drawer, 'hidden', false);
    this.drawerTimer = 0;
    this.refreshDrawer(s);
  }

  closeDrawer(): void {
    this.drawerKind = null;
    toggleClass(this.drawer, 'hidden', true);
  }

  private refreshDrawer(s: SurfaceSim): void {
    const base = s.base;
    if (this.drawerKind === 'build') {
      for (const [k, b] of this.moduleButtons) {
        b.disabled = false;
        toggleClass(b, 'unaffordable', !base.canAfford(k) || base.energy < MODULES[k].energy);
      }
    } else if (this.drawerKind === 'equipment') {
      for (const [k, b] of this.equipButtons) {
        const st = s.canDeploy(k);
        b.disabled = st !== 'ok';
        setText(b.children[1] as HTMLElement, st === 'ok' ? t('equipment.ok') : t(`equipment.${st}` as TranslationKey));
      }
    } else if (this.drawerKind === 'status') {
      const pb = base.balance();
      const lines: HTMLElement[] = [
        el('div', { class: 'num', text: t('status.power', { p: formatNumber(pb.production, 1), d: formatNumber(pb.demand, 1), n: formatNumber(pb.net, 1) }) }),
        el('div', { class: 'num', text: t('status.battery', { e: formatNumber(pb.energy, 1), c: formatNumber(pb.energyCapacity, 0) }) }),
        el('div', { class: 'num', text: t('status.o2', { v: formatNumber(base.o2, 1), c: formatNumber(base.capacity('o2'), 0) }) }),
        el('div', { class: 'num', text: t('status.water', { v: formatNumber(base.resources.water, 0), c: formatNumber(base.capacity('water'), 0) }) }),
        el('div', { class: 'num', text: t('status.regolith', { v: formatNumber(base.resources.regolith, 0), c: formatNumber(base.capacity('regolith'), 0) }) }),
        el('div', { class: 'num', text: t('status.metal', { v: formatNumber(base.resources.metal, 0), c: formatNumber(base.capacity('metal'), 0) }) }),
        el('div', { class: 'label', text: t('status.modules') }),
      ];
      if (base.modules.length === 0) lines.push(el('div', { class: 'dim', text: t('status.noModules') }));
      for (const m of base.modules) {
        lines.push(
          el('div', { class: `nrow mstate-${m.state}` }, [
            el('span', { text: t(`module.${m.kind}` as TranslationKey) }),
            el('span', { class: 'num', text: t(`mstate.${m.state}` as TranslationKey, { p: Math.round(m.progress * 100) }) }),
          ]),
        );
      }
      const ex = s.explorationProgress();
      lines.push(el('div', { class: 'label', text: t('status.objectives') }));
      for (const id of OBJECTIVES) {
        lines.push(el('div', { class: base.objectives[id] ? 'ok' : 'dim', text: `${base.objectives[id] ? '✓' : '○'} ${t(`objective.${id}` as TranslationKey)}` }));
      }
      lines.push(el('div', { class: 'num', text: t('status.science', { s: ex.samples, st: s.samples.length, e: ex.equipment }) }));
      lines.push(el('div', { class: 'num dim', text: t('eva.inventory', { rock: s.inventory.rock, regolith: s.inventory.regolith, ice: s.inventory.ice }) }));
      this.statusBody.replaceChildren(...lines);
    }
  }

  update(dt: number, st: SurfaceHudState): void {
    const s = st.surface;
    const eva = s.mode === 'eva';
    toggleClass(this.root, 'outside', eva);
    const o2 = Math.max(0, s.o2);
    setText(this.o2Text, formatNumber(o2 * 100, 0));
    this.o2Fill.style.width = `${o2 * 100}%`;
    toggleClass(this.o2Text, 'warn', o2 < 0.3);
    toggleClass(this.o2Text, 'crit', o2 < 0.15);
    toggleClass(this.o2Fill, 'crit', o2 < 0.15);
    setText(this.temp, formatNumber(s.temperature, 0));
    setText(this.sun, t(s.shade ? 'eva.shade' : 'eva.sun'));
    setText(this.dist, formatNumber(s.distanceToShip(), 0));
    const ex = s.explorationProgress();
    setText(this.samples, t('eva.samples', { n: ex.samples, total: s.samples.length }));
    setText(this.met, `T+${formatMet(st.met)}`);

    // Compass strip: 120° field across the strip, centred on the heading.
    const h = s.heading();
    const labels = document.documentElement.lang === 'en' ? COMPASS_EN : COMPASS;
    for (const m of this.compassMarks) {
      let d = m.deg - h;
      d = ((d + 540) % 360) - 180;
      const vis = Math.abs(d) < 60;
      m.node.style.display = vis ? '' : 'none';
      if (vis) m.node.style.left = `${50 + (d / 60) * 50}%`;
      if (m.deg % 45 === 0) setText(m.node, labels[m.deg / 45]!);
    }
    const p = s.player;
    const toShip = (Math.atan2(s.ship.x - p.x, s.ship.z - p.z) * 180) / Math.PI;
    let ds = ((toShip - h + 540) % 360) - 180;
    ds = Math.max(-60, Math.min(60, ds));
    this.shipMark.style.left = `${50 + (ds / 60) * 50}%`;

    // Objectives.
    OBJECTIVES.forEach((id, i) => toggleClass(this.objRows[i]!, 'done', s.base.objectives[id]));

    // Centre: airlock or activity progress.
    let centre: string | null = null;
    let frac = 0;
    if (s.mode === 'airlockOut' || s.mode === 'airlockIn') {
      centre = t(s.mode === 'airlockOut' ? 'eva.airlockOut' : 'eva.airlockIn');
      frac = s.airlockProgress();
    } else if (s.activity) {
      centre = t(`eva.act.${s.activity.kind}` as TranslationKey);
      frac = s.activity.kind === 'refill' ? o2 : s.activity.t / s.activity.duration;
    }
    toggleClass(this.centre, 'hidden', centre === null);
    if (centre) {
      setText(this.centreText, centre);
      this.centreBar.style.width = `${Math.min(1, frac) * 100}%`;
    }

    // Context action.
    const it = eva && !s.activity && !st.placing ? s.interaction() : null;
    toggleClass(this.interactBtn, 'hidden', !it);
    if (it) {
      const label =
        it.kind === 'airlock'
          ? t('eva.do.airlock')
          : it.kind === 'refill'
            ? t(it.source === 'ship' ? 'eva.do.refillShip' : 'eva.do.refillBase')
            : it.kind === 'sample'
              ? t('eva.do.sample', { kind: t(`sample.${it.sample}` as TranslationKey) })
              : it.kind === 'boulder'
                ? t('eva.do.boulder')
                : t('eva.do.dig');
      setText(this.interactLabel, label);
    }

    // Placement bar.
    toggleClass(this.placeBar, 'hidden', !st.placing);
    if (st.placing) {
      setText(this.placeName, t(`module.${st.placing.kind}` as TranslationKey));
      const r = st.placing.result;
      setText(this.placeReason, r.ok ? t('build.ok') : t(`build.reason.${r.reason}` as TranslationKey));
      toggleClass(this.placeReason, 'crit', !r.ok);
      this.confirmBtn.disabled = !r.ok;
    }

    // Base warnings.
    const warn = s.base.warnings.map((w) => t(`warning.${w}` as TranslationKey));
    const key = warn.join('|');
    if (this.warnings.dataset.key !== key) {
      this.warnings.dataset.key = key;
      this.warnings.replaceChildren(...warn.map((w) => el('div', { class: 'box warn', text: w })));
    }

    if (this.drawerKind) {
      this.drawerTimer -= dt;
      if (this.drawerTimer <= 0) {
        this.drawerTimer = 0.5;
        this.refreshDrawer(s);
      }
    }
    setText(this.fpsEl, st.fps ?? '');
  }
}

/** End screen when all base objectives are complete. */
export function buildEndScreen(stats: { modules: number; samples: number; equipment: number; evaTime: number }, onContinue: () => void, onMenu: () => void): HTMLElement {
  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel center outcome ok end-screen' }, [
      el('h2', { text: t('end.title') }),
      el('p', { text: t('end.body') }),
      el('p', {
        class: 'note num',
        text: t('end.stats', { m: stats.modules, s: stats.samples, e: stats.equipment, t: formatMet(stats.evaTime) }),
      }),
      el('div', { class: 'actions' }, [button(t('pause.mainMenu'), onMenu), button(t('end.continue'), onContinue, 'primary')]),
    ]),
  ]);
}
