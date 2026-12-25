import {
  parseBsp,
  parseMd3Shaders,
  parseQvmStrings,
  parseShaderScript,
  parseSkinShaders,
  stripExtension,
} from './formats';
import { contents, type Entry, must } from './zip';

/** The merged game directory, keyed by lower-case path. */
export type Files = Map<string, Entry>;

/** ioquake3's image loader order, used when the named extension is absent. */
const IMAGE = ['png', 'tga', 'jpg', 'jpeg', 'pcx', 'bmp'];
const SOUND = ['wav', 'ogg', 'opus'];

const CORE =
  /^(vm\/|botfiles\/|fonts\/|gfx\/|menu\/|icons\/|sprites\/|default\.cfg$|scripts\/.*\.(shader|bot)$|scripts\/shaderlist\.txt$|models\/(weapons2|weapons|ammo|powerups|weaphits|gibs|flags)\/|sound\/(weapons|items|misc|feedback|teamplay|le|movers)\/|sound\/player\/[^/]+$|sound\/player\/(footsteps|announce)\/)/;

export class Resolver {
  readonly files: Files;
  private readonly shaders = new Map<string, Set<string>>();
  private readonly models: Set<string>;

  constructor(files: Files, models: readonly string[]) {
    this.files = files;
    this.models = new Set(models);
    for (const [path, entry] of files)
      if (path.endsWith('.shader')) parseShaderScript(contents(entry), this.shaders);
  }

  /** Everything needed regardless of which map is loaded. */
  core(): Set<string> {
    const out = new Set<string>();
    for (const path of this.files.keys()) {
      const model = /^(?:models\/players|sound\/player)\/([^/]+)\//.exec(path)?.[1];
      const announced = /^sound\/player\/announce\/(.+)_wins\.wav$/.exec(path)?.[1];
      if (announced && !this.models.has(announced)) continue;
      if (CORE.test(path) || (model && this.models.has(model))) this.file(path, out);
    }
    for (const [path, entry] of this.files)
      if (path.startsWith('vm/'))
        for (const text of parseQvmStrings(contents(entry))) {
          this.reference(text, out);
          this.frames(text.toLowerCase(), out);
        }
    // Registered by the engine itself, not by the game code.
    for (const name of ['gfx/2d/bigchars', 'white', 'console', 'projectionshadow', 'flareshader'])
      this.shader(name, out);
    this.shader('sun', out);
    return out;
  }

  map(name: string): Set<string> {
    const out = new Set<string>();
    const bsp = this.files.get(`maps/${name}.bsp`);
    if (!bsp) throw new Error(`Unknown map ${name}`);
    for (const path of [`maps/${name}.bsp`, `maps/${name}.aas`]) {
      if (!this.files.has(path)) throw new Error(`Missing ${path}`);
      out.add(path);
    }
    this.image(`levelshots/${name}`, out);
    const { shaders, entities } = parseBsp(contents(bsp));
    for (const shader of shaders) this.shader(shader, out);
    for (const [key, value] of entities) {
      if (key === 'music') for (const part of value.split(/\s+/)) this.sound(part, out);
      else if (key === 'noise') this.sound(value, out);
      else if (key === 'model' || key === 'model2') this.model(value, out);
      else if (/shader/i.test(key)) this.shader(value, out);
    }
    return out;
  }

  /** Particle animations: the game code names a stem and appends the frame number. */
  private frames(stem: string, out: Set<string>): void {
    if (!this.shaders.has(`${stem}1`)) return;
    for (let frame = 1; this.shaders.has(`${stem}${frame}`); frame++)
      this.shader(`${stem}${frame}`, out);
  }

  private reference(text: string, out: Set<string>): void {
    const path = text.toLowerCase();
    if (path.includes('%') || path.includes(' ')) {
      // "music/loss.wav"-style pairs: a string holding several paths.
      if (path.startsWith('music')) for (const part of path.split(' ')) this.sound(part, out);
      return;
    }
    const owner = /^(?:models\/players|sound\/player)\/([^/]+)\//.exec(path)?.[1];
    if (owner && !this.models.has(owner) && this.files.has(path)) {
      if (!/^(footsteps|announce)$/.test(owner)) return;
    }
    if (path.endsWith('.md3')) this.model(path, out);
    else if (/\.(wav|ogg|opus)$/.test(path)) this.sound(path, out);
    else if (path.endsWith('.skin') || /\.(cfg|txt)$/.test(path)) {
      if (this.files.has(path)) this.file(path, out);
    } else this.shader(path, out);
  }

  /** Adds a file and whatever it names. */
  private file(path: string, out: Set<string>): void {
    if (out.has(path)) return;
    out.add(path);
    const entry = must(this.files.get(path), path);
    if (path.endsWith('.md3'))
      for (const shader of parseMd3Shaders(contents(entry))) this.shader(shader, out);
    else if (path.endsWith('.skin'))
      for (const shader of parseSkinShaders(contents(entry))) this.shader(shader, out);
  }

  private model(value: string, out: Set<string>): void {
    const path = value.toLowerCase().replaceAll('\\', '/');
    if (!path.endsWith('.md3')) return;
    for (const name of [path, ...[1, 2].map(lod => path.replace(/\.md3$/, `_${lod}.md3`))])
      if (this.files.has(name)) this.file(name, out);
  }

  private shader(value: string, out: Set<string>): void {
    const path = value.toLowerCase().replaceAll('\\', '/');
    const images = this.shaders.get(stripExtension(path));
    // A defined shader wins over an image of the same name, but keep the image for NoMip users.
    if (images) for (const image of images) this.image(image, out);
    this.image(path, out);
  }

  private image(value: string, out: Set<string>): void {
    this.withExtensions(value.toLowerCase().replaceAll('\\', '/'), IMAGE, out);
  }

  private sound(value: string, out: Set<string>): void {
    // Some maps write the noise path with a leading slash, which the engine tolerates.
    const path = value.toLowerCase().replaceAll('\\', '/').replace(/^\/+/, '');
    if (path && !path.startsWith('*')) this.withExtensions(path, SOUND, out);
  }

  private withExtensions(path: string, extensions: string[], out: Set<string>): void {
    if (/\.[^./]*$/.test(path) && this.files.has(path)) {
      out.add(path);
      return;
    }
    const stem = stripExtension(path);
    const found = extensions.map(ext => `${stem}.${ext}`).find(name => this.files.has(name));
    if (found) out.add(found);
  }
}
