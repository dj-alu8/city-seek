import { Scene } from 'three';
import { CameraRig, ELEVATION } from '../camera/CameraRig';
import { Figure, SpriteSheets } from '../character/Figure';
import { Player } from '../character/Player';
import { Blobs } from '../entities/Blobs';
import { Discovery } from '../entities/Discovery';
import { createPeople, type Person } from '../entities/Npcs';
import { Traffic } from '../entities/Traffic';
import { Environment } from '../environment/Environment';
import { nearestTarget, targetName, type Target } from '../interaction/Interactions';
import type { Shot } from '../quest/book';
import { Hunt } from '../quest/Hunt';
import type { Outcome } from '../quest/QuestLog';
import type { Spot } from '../quest/spots';
import { shared } from '../renderer/materials';
import { Pipeline } from '../renderer/Pipeline';
import { understand } from '../semantic';
import { kindOf } from '../semantic/kinds';
import { Hud } from '../ui/Hud';
import { Minimap } from '../ui/Minimap';
import { QuestHud } from '../ui/QuestHud';
import { fetchJson, loadPackage, type MapPackage, type Travel } from '../world/MapPackage';
import { placeName } from '../world/places';
import { World } from '../world/World';
import { Governor } from './Governor';
import { Input } from './input';
import { QUALITY, saveQuality, type Quality, type QualityName } from './quality';
import { rememberMap } from './storage';

const PLAYER_SPRITE = 'player';
/** Game hours per real second when time flows by itself. */
const TIME_FLOW = 1 / 30;
/** Seconds between minimap and place-name updates. */
const HUD_STEP = 0.08;
/** Seconds between automatic saves. */
const SAVE_STEP = 4;
/** Width of a photo clue in pixels; photos are 4:3. */
const PHOTO_WIDTH = 480;
const TREASURE_VIEW = 13;

/** Everything that belongs to the map currently loaded. */
interface Stage {
  map: MapPackage;
  scene: Scene;
  world: World;
  environment: Environment;
  people: Person[];
  player: Player;
  traffic: Traffic;
  blobs: Blobs;
  minimap: Minimap;
  discovery: Discovery;
}

export class Game {
  readonly rig = new CameraRig();
  private stick = { x: 0, y: 0 };
  private pipeline!: Pipeline;
  private input!: Input;
  private hud: Hud;
  private quests: QuestHud;
  private hunt: Hunt | null = null;
  private photos = new Map<string, HTMLCanvasElement>();
  private saveWait = SAVE_STEP;
  /** A treasure is being revealed. */
  private finding = false;
  private stage: Stage | null = null;
  private quality: Quality;
  private hour = 12;
  private cycle = false;
  private time = 0;
  private last = 0;
  private hudWait = 0;
  private busy = false;
  private target: Target | null = null;
  private frameMs: number[] = [];
  private governor = new Governor();

  private constructor(private host: HTMLElement, quality: QualityName, private sheets: SpriteSheets) {
    this.quality = QUALITY[quality];
    this.openPipeline();
    this.hud = new Hud(host, this.stick, {
      rotate: (step) => this.rig.rotate(step),
      zoom: (factor) => this.rig.zoomBy(factor),
      interact: () => void this.interact(),
      quality: (name) => void this.setQuality(name),
      hour: (hour) => this.setHour(hour),
      cycle: (on) => (this.cycle = on),
    }, quality);
    this.quests = new QuestHud({
      start: (id) => void this.startQuest(id),
      pause: () => this.changeQuest(() => this.hunt!.log.pause()),
      hint: () => this.changeQuest(() => this.hunt!.log.hint()),
      photo: (shot) => this.photo(shot),
      opened: () => this.hud.joystick.release(),
    });
    this.hud.add(...this.quests.parts);
    addEventListener('resize', () => this.resize());
    addEventListener('pagehide', () => this.store());
    document.addEventListener('visibilitychange', () => document.hidden && this.store());
  }

  static async start(host: HTMLElement, mapId: string, quality: QualityName): Promise<Game> {
    const game = new Game(host, quality, await SpriteSheets.open(fetchJson));
    await game.enter({ map: mapId });
    requestAnimationFrame(game.frame);
    return game;
  }

  /** Loads a map and places the player; used at the start and for every transition. */
  async enter(travel: Travel): Promise<void> {
    this.busy = true;
    this.hud.loading('正在整理街道…', 0);
    try {
      const map = await loadPackage(travel.map, fetchJson);
      const { spawn, startTime } = map.meta;
      const first = !this.stage;
      this.store();
      this.photos.clear();
      await this.build(map, travel.x ?? spawn.x, travel.z ?? spawn.z, spawn.facing);
      this.hunt = new Hunt(understand(map, this.stage!.world.collision));
      const { player: left, hour } = this.hunt.save;
      // Coming back to the game continues where it stopped; walking in from another map does not.
      const resume = first && left && this.hunt.query.reachable(left.x, left.z) ? left : null;
      if (resume) this.stage!.player.place(resume.x, resume.z);
      this.rig.set(resume?.quarter ?? spawn.quarter ?? 0, this.rig.view);
      this.rig.snap(this.stage!.player.x, this.stage!.player.z);
      await this.open(first ? hour ?? startTime : this.hour);
      rememberMap(map.meta.id);
    } catch (error) {
      console.error(error);
      this.hud.fail(error instanceof Error ? error.message : '地圖載入失敗');
    }
  }

  async setQuality(name: QualityName): Promise<void> {
    if (this.busy || this.finding || name === this.quality.name || !this.stage) return;
    this.busy = true;
    saveQuality(name);
    this.quality = QUALITY[name];
    const { map, player } = this.stage;
    const { x, z, figure: { heading } } = player;
    this.hud.dialogue.close(null);
    this.hud.loading('正在調整畫質…', 0);
    try {
      this.leave();
      // Multisampling is fixed when a WebGL context is made, so a new quality gets a new renderer.
      this.pipeline.dispose();
      this.openPipeline();
      await this.build(map, x, z, heading);
      await this.open(this.hour);
    } catch (error) {
      console.error(error);
      this.hud.fail('無法套用這個畫質');
    }
  }

  setHour(hour: number): void {
    this.hour = hour;
    this.stage?.environment.setHour(hour);
    this.hud.setHour(hour);
  }

  /** A snapshot for tests and performance measurements. */
  get state() {
    const s = this.stage;
    if (!s) return null;
    const { info } = this.pipeline.renderer;
    return {
      map: s.map.meta.id, x: s.player.x, z: s.player.z, heading: s.player.figure.heading,
      yaw: this.rig.yaw, view: this.rig.view, turning: this.rig.turning,
      hour: this.hour, quality: this.quality.name, faded: s.world.fadedCount, vehicles: s.traffic.count,
      quest: this.hunt?.log.active?.id ?? null, step: this.hunt?.log.active ? this.hunt.log.state(this.hunt.log.active).stage : 0,
      explored: this.hunt?.explorer.share ?? 0, finding: this.finding,
      busy: this.busy, dialogue: this.hud.dialogue.open, target: this.target && targetName(this.target),
      calls: info.render.calls, triangles: info.render.triangles,
      geometries: info.memory.geometries, textures: info.memory.textures,
      scale: this.governor.scale, atlas: s.world.atlas.usage, frameMs: this.frameMs,
    };
  }

  /** Moves the player directly; used by tests and for screenshots. */
  place(x: number, z: number, quarter?: number, view?: number): void {
    const { player } = this.stage!;
    player.place(x, z, player.figure.heading);
    if (quarter !== undefined) this.rig.set(quarter, view ?? this.rig.view);
    this.rig.snap(player.x, player.z);
  }

  /** What the debug tools look at. */
  get inspect() {
    return this.stage && this.hunt && { stage: this.stage, hunt: this.hunt, rig: this.rig };
  }

  /** Forgets all progress on this map. */
  resetProgress(): void {
    if (!this.finding) this.changeQuest(() => this.hunt!.reset());
  }

  /** Runs something that changes the quests, then shows and keeps the result. */
  changeQuest(change: () => void): void {
    if (!this.hunt) return;
    change();
    this.quests.refresh();
    this.store();
  }

  private openPipeline(): void {
    this.pipeline = new Pipeline(this.host, this.quality);
    this.governor = new Governor();
    this.input?.dispose();
    this.input = new Input(this.pipeline.renderer.domElement, {
      rotate: (step) => this.rig.rotate(step),
      zoom: (factor) => this.rig.zoomBy(factor),
      interact: () => void this.interact(),
    }, this.stick);
    this.resize();
  }

  private async build(map: MapPackage, x: number, z: number, heading: number): Promise<void> {
    const text = `正在搭建「${map.meta.name.zh}」…`;
    const [world, people, sprite] = await Promise.all([
      World.build(map, this.quality, (share) => this.hud.loading(text, 0.05 + share * 0.9)),
      createPeople(map.npcs, this.sheets),
      this.sheets.load(PLAYER_SPRITE),
    ]);
    this.leave();
    const scene = new Scene();
    const environment = new Environment(scene, this.quality);
    environment.setRange(map.meta.radius);
    const player = new Player(new Figure(this.sheets.sheet, sprite, x, z), world.collision);
    player.place(x, z, heading);
    const traffic = new Traffic(map.traffic, map.meta.radius + 45, map.meta.seed, world.tiles, world.materials.colored, this.quality.traffic);
    // Vehicles add their own tiles to the atlas.
    world.atlas.finish();
    const blobs = new Blobs(world.dot, 64);
    const discovery = new Discovery(world.tiles.white, world.materials, world.dot);
    scene.add(world.group, traffic.group, blobs.group, discovery.group, player.figure.mesh, ...people.map((p) => p.figure.mesh));
    this.stage = { map, scene, world, environment, people, player, traffic, blobs, minimap: new Minimap(map), discovery };
    this.rig.snap(player.x, player.z);
  }

  private async open(hour: number): Promise<void> {
    const { map, minimap, scene } = this.stage!;
    this.setHour(hour);
    this.hud.enter(map.meta, minimap);
    await this.pipeline.prepare(scene, this.rig.camera);
    this.draw(0);
    this.quests.use({ hunt: this.hunt!, minimap, player: () => this.stage!.player });
    this.hud.loaded();
    this.busy = false;
  }

  private leave(): void {
    const s = this.stage;
    if (!s) return;
    this.stage = this.target = null;
    s.traffic.dispose();
    s.blobs.dispose();
    s.discovery.dispose();
    s.player.figure.dispose();
    for (const p of s.people) p.figure.dispose();
    s.environment.dispose();
    s.world.dispose();
  }

  private resize(): void {
    this.rig.resize(innerWidth, innerHeight);
    this.pipeline.resize(innerWidth, innerHeight, this.governor.scale);
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const since = now - this.last;
    const dt = Math.min(0.05, since / 1000);
    this.last = now;
    if (!this.stage || this.busy) return this.governor.pause();
    const start = performance.now();
    // Changing the size clears the canvas, so it happens just before a frame is drawn.
    if (this.governor.frame(since, this.frameMs.at(-1) ?? 0)) this.resize();
    this.draw(dt);
    this.frameMs.push(performance.now() - start);
    if (this.frameMs.length > 240) this.frameMs.shift();
  };

  private draw(dt: number): void {
    const { scene, map, world, environment, people, player, traffic, blobs, minimap, discovery } = this.stage!;
    const hunt = this.hunt!;
    const { dialogue } = this.hud;
    this.time += dt;
    shared.uTime.value = this.time;
    dialogue.update(dt);
    if (this.cycle) this.setHour((this.hour + dt * TIME_FLOW) % 24);

    const waiting = dialogue.open || this.quests.modal || this.finding;
    player.update(dt, waiting ? [0, 0] : this.input.direction(), this.rig.yaw);
    for (const p of people) p.update(dt, this.rig.yaw, player.x, player.z);

    blobs.begin(environment.night);
    const [px, pz] = traffic.update(dt, this.time, player.x, player.z, blobs);
    if (px || pz) player.push(px, pz);
    blobs.shadow(player.x, player.z, 1.15, 1.15, 0);
    for (const p of people) blobs.shadow(p.figure.x, p.figure.z, 1.15, 1.15, 0);
    discovery.update(dt);
    if (discovery.running) blobs.shadow(discovery.group.position.x, discovery.group.position.z, 1.5, 1.2, discovery.group.rotation.y);
    blobs.end();

    this.rig.update(dt, player.x, player.z);
    const { x, z } = this.rig.target;
    shared.uPlayer.value.set(player.x, 0.9, player.z);
    world.reveal(player.x, player.z, this.rig.yaw, ELEVATION);
    if (world.update(dt, x, z, this.rig.reach, this.rig.view)) environment.touch();
    world.tick(this.time);
    environment.follow(x, z, this.rig.reach);

    this.target = waiting ? null : nearestTarget(player.x, player.z, people, map.interactables, hunt.offers);
    this.hud.setPrompt(this.target && targetName(this.target), this.target?.kind === 'spot' ? 'search' : this.target?.kind === 'photo' ? 'camera' : 'talk');
    this.hudWait -= dt;
    if (this.hudWait <= 0) {
      this.hudWait = HUD_STEP;
      this.hud.setPlace(placeName(map, player.x, player.z));
      minimap.draw(player.x, player.z, player.figure.heading, this.rig.yaw, people.map((p) => p.figure));
      if (!hunt.empty && dt) this.discover(hunt.visit(player.x, player.z));
    }
    this.saveWait -= dt;
    if (this.saveWait <= 0) this.store();
    this.pipeline.render(scene, this.rig.camera);
  }

  private async interact(): Promise<void> {
    const { dialogue } = this.hud;
    if (this.busy) return;
    if (this.quests.modal) return this.quests.act();
    if (dialogue.open) {
      dialogue.advance();
      return;
    }
    const t = this.target;
    if (!t || !this.stage) return;
    this.hud.joystick.release();
    if (t.kind === 'person') {
      const { person } = t;
      person.talking = true;
      this.stage.player.figure.face(person.figure.x, person.figure.z);
      await dialogue.show(person.data.name, person.data.lines);
      person.talking = false;
      return;
    }
    if (t.kind === 'spot') return this.search(t.spot);
    if (t.kind === 'photo') return this.settle(this.hunt!.log.compare(this.stage.player.x, this.stage.player.z, this.rig.quarter, this.hour));
    const { label, action } = t.thing;
    const choice = await dialogue.show(label, action.lines, action.type === 'choice' ? action.options : []);
    if (choice?.lines) await dialogue.show(label, choice.lines);
    if (choice?.travel && !this.busy) await this.enter(choice.travel);
  }

  private async startQuest(id: string): Promise<void> {
    const { log } = this.hunt!;
    if (this.finding || !log.start(id)) return;
    const quest = log.active!;
    this.quests.notebook.close();
    this.changeQuest(() => {});
    await this.hud.dialogue.show(quest.title, [quest.intro, log.stage!.clue]);
  }

  private async search(spot: Spot): Promise<void> {
    const { player } = this.stage!;
    player.figure.face(spot.entity.x, spot.entity.z);
    const outcome = this.hunt!.log.search(spot.entity.id, this.hour);
    if (outcome.kind === 'nothing') this.quests.toast('search', `${kindOf(spot.entity.type).hide ?? '這裡'}什麼都沒有`, '再讀一次線索，或打開筆記本看提示。');
    await this.settle(outcome);
  }

  /** Shows what a search or a photo led to. */
  private async settle(outcome: Outcome): Promise<void> {
    const { dialogue } = this.hud;
    const { log } = this.hunt!;
    const photo = this.target?.kind === 'photo';
    if (outcome.kind === 'angle') this.quests.toast('camera', '位置對了，方向還不一樣', '轉動視角，再比對一次。');
    if (outcome.kind === 'nothing' && photo) this.quests.toast('camera', '景色對不上', '拍照的人不是站在這裡。');
    if (outcome.kind === 'stage') {
      const { title } = log.active!;
      this.changeQuest(() => {});
      await dialogue.show(title, [...outcome.found, log.stage!.clue]);
    }
    if (outcome.kind === 'treasure') await this.reveal(outcome);
    this.congratulate(log.award());
    this.store();
  }

  private async reveal(outcome: Extract<Outcome, { kind: 'treasure' }>): Promise<void> {
    const { player, discovery } = this.stage!;
    this.finding = true;
    try {
      // Progress counts from here on, even if the page is closed during the show.
      this.changeQuest(() => {});
      if (outcome.found.length) await this.hud.dialogue.show(outcome.quest.title, outcome.found);
      const [x, z] = this.openGround();
      player.figure.face(x, z);
      this.rig.focus(TREASURE_VIEW);
      await discovery.play(x, z, this.rig.yaw);
      await this.quests.reward(outcome);
    } finally {
      this.rig.focus(null);
      discovery.hide();
      this.finding = false;
    }
  }

  /** A free spot next to the player, on the side the camera looks from. */
  private openGround(): [number, number] {
    const { x, z } = this.stage!.player;
    const at = (turn: number): [number, number] => [x + Math.sin(this.rig.yaw + turn) * 1.3, z + Math.cos(this.rig.yaw + turn) * 1.3];
    return [0, 0.7, -0.7, 1.4, -1.4].map(at).find(([a, b]) => this.hunt!.query.reachable(a, b)) ?? at(0);
  }

  private discover({ landmarks, achievements }: ReturnType<Hunt['visit']>): void {
    for (const l of landmarks) this.quests.toast('pin', `發現地標：${l.name}`, l.text);
    this.congratulate(achievements);
  }

  private congratulate(achievements: ReturnType<Hunt['visit']>['achievements']): void {
    for (const a of achievements) this.quests.toast('medal', `成就：${a.name}`, a.text);
  }

  private store(): void {
    this.saveWait = SAVE_STEP;
    // While a map loads, the stage may already belong to the next one.
    if (!this.hunt || !this.stage || this.hunt.query.world.map !== this.stage.map) return;
    const { player } = this.stage;
    this.hunt.save.player = { x: +player.x.toFixed(2), z: +player.z.toFixed(2), quarter: this.rig.quarter };
    this.hunt.save.hour = +this.hour.toFixed(2);
    this.hunt.store();
  }

  /** A photo clue, taken from the very scene the player walks in, so it can never show something that is not there. */
  private photo(shot: Shot): HTMLCanvasElement | null {
    const key = JSON.stringify(shot);
    const known = this.photos.get(key);
    if (known || !this.stage) return known ?? null;
    const { scene, world, environment, people, player, traffic, blobs } = this.stage;
    const { hour } = this;
    const aspect = innerWidth / innerHeight;
    const eye = new CameraRig();
    eye.resize(innerWidth, innerHeight);
    // The picture is a 4:3 cut from the middle of the screen.
    eye.aim(shot.x, shot.z, shot.quarter, Math.max(shot.span * 0.75, shot.span / aspect));
    const extras = [player.figure.mesh, ...people.map((p) => p.figure.mesh), traffic.group, blobs.group];
    const look = (rig: CameraRig, x: number, z: number) => {
      shared.uPlayer.value.set(x, 0.9, z);
      world.reveal(x, z, rig.yaw, ELEVATION);
      // Long enough for every fade to finish.
      world.update(10, rig.target.x, rig.target.z, rig.reach, rig.view);
      environment.touch();
      environment.follow(rig.target.x, rig.target.z, rig.reach);
    };
    for (const o of extras) o.visible = false;
    environment.setHour(shot.hour);
    look(eye, shot.x, shot.z);
    this.pipeline.render(scene, eye.camera);
    const source = this.pipeline.renderer.domElement;
    const width = (source.height * shot.span) / eye.view;
    const height = width * 0.75;
    const photo = document.createElement('canvas');
    photo.width = PHOTO_WIDTH;
    photo.height = PHOTO_WIDTH * 0.75;
    photo.getContext('2d')!.drawImage(source, (source.width - width) / 2, (source.height - height) / 2, width, height, 0, 0, photo.width, photo.height);
    // Put everything back before the browser shows anything.
    for (const o of extras) o.visible = true;
    environment.setHour(hour);
    look(this.rig, player.x, player.z);
    this.pipeline.render(scene, this.rig.camera);
    this.photos.set(key, photo);
    return photo;
  }
}
