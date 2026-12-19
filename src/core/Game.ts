import { Scene } from 'three';
import { CameraRig, ELEVATION } from '../camera/CameraRig';
import { Figure, SpriteSheets } from '../character/Figure';
import { Player } from '../character/Player';
import { Blobs } from '../entities/Blobs';
import { createPeople, type Person } from '../entities/Npcs';
import { Traffic } from '../entities/Traffic';
import { Environment } from '../environment/Environment';
import { nearestTarget, targetName, type Target } from '../interaction/Interactions';
import { shared } from '../renderer/materials';
import { Pipeline } from '../renderer/Pipeline';
import { Hud } from '../ui/Hud';
import { Minimap } from '../ui/Minimap';
import { fetchJson, loadPackage, type MapPackage, type Travel } from '../world/MapPackage';
import { placeName } from '../world/places';
import { World } from '../world/World';
import { Governor } from './Governor';
import { Input } from './input';
import { QUALITY, saveQuality, type Quality, type QualityName } from './quality';

const PLAYER_SPRITE = 'player';
/** Game hours per real second when time flows by itself. */
const TIME_FLOW = 1 / 30;
/** Seconds between minimap and place-name updates. */
const HUD_STEP = 0.08;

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
}

export class Game {
  readonly rig = new CameraRig();
  private stick = { x: 0, y: 0 };
  private pipeline!: Pipeline;
  private input!: Input;
  private hud: Hud;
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
    addEventListener('resize', () => this.resize());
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
      await this.build(map, travel.x ?? spawn.x, travel.z ?? spawn.z, spawn.facing);
      this.rig.set(spawn.quarter ?? 0, this.rig.view);
      this.rig.snap(this.stage!.player.x, this.stage!.player.z);
      await this.open(first ? startTime : this.hour);
    } catch (error) {
      console.error(error);
      this.hud.fail(error instanceof Error ? error.message : '地圖載入失敗');
    }
  }

  async setQuality(name: QualityName): Promise<void> {
    if (this.busy || name === this.quality.name || !this.stage) return;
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
    scene.add(world.group, traffic.group, blobs.group, player.figure.mesh, ...people.map((p) => p.figure.mesh));
    this.stage = { map, scene, world, environment, people, player, traffic, blobs, minimap: new Minimap(map) };
    this.rig.snap(player.x, player.z);
  }

  private async open(hour: number): Promise<void> {
    const { map, minimap, scene } = this.stage!;
    this.setHour(hour);
    this.hud.enter(map.meta, minimap);
    await this.pipeline.prepare(scene, this.rig.camera);
    this.draw(0);
    this.hud.loaded();
    this.busy = false;
  }

  private leave(): void {
    const s = this.stage;
    if (!s) return;
    this.stage = this.target = null;
    s.traffic.dispose();
    s.blobs.dispose();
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
    const { scene, map, world, environment, people, player, traffic, blobs, minimap } = this.stage!;
    const { dialogue } = this.hud;
    this.time += dt;
    shared.uTime.value = this.time;
    dialogue.update(dt);
    if (this.cycle) this.setHour((this.hour + dt * TIME_FLOW) % 24);

    player.update(dt, dialogue.open ? [0, 0] : this.input.direction(), this.rig.yaw);
    for (const p of people) p.update(dt, this.rig.yaw, player.x, player.z);

    blobs.begin(environment.night);
    const [px, pz] = traffic.update(dt, this.time, player.x, player.z, blobs);
    if (px || pz) player.push(px, pz);
    blobs.shadow(player.x, player.z, 1.15, 1.15, 0);
    for (const p of people) blobs.shadow(p.figure.x, p.figure.z, 1.15, 1.15, 0);
    blobs.end();

    this.rig.update(dt, player.x, player.z);
    const { x, z } = this.rig.target;
    shared.uPlayer.value.set(player.x, 0.9, player.z);
    world.reveal(player.x, player.z, this.rig.yaw, ELEVATION);
    if (world.update(dt, x, z, this.rig.reach, this.rig.view)) environment.touch();
    world.tick(this.time);
    environment.follow(x, z, this.rig.reach);

    this.target = dialogue.open ? null : nearestTarget(player.x, player.z, people, map.interactables);
    this.hud.setPrompt(this.target && targetName(this.target));
    this.hudWait -= dt;
    if (this.hudWait <= 0) {
      this.hudWait = HUD_STEP;
      this.hud.setPlace(placeName(map, player.x, player.z));
      minimap.draw(player.x, player.z, player.figure.heading, this.rig.yaw, people.map((p) => p.figure));
    }
    this.pipeline.render(scene, this.rig.camera);
  }

  private async interact(): Promise<void> {
    const { dialogue } = this.hud;
    if (this.busy) return;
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
    const { label, action } = t.thing;
    const choice = await dialogue.show(label, action.lines, action.type === 'choice' ? action.options : []);
    if (choice?.lines) await dialogue.show(label, choice.lines);
    if (choice?.travel && !this.busy) await this.enter(choice.travel);
  }
}
