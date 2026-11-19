export interface Picture { id: string; width: number; height: number; position: number }
export interface Person { id: string; name: string; avatar: string; following: boolean }
export interface Post {
  id: string; author: Person; title: string; caption: string; tags: string[]; section: string; created_at: string;
  feedback_question: string;
  nsfw: boolean;
  pictures: Picture[]; likes: number; comments: number; liked: boolean; saved: boolean; votes: number; voted: boolean;
}
export interface Section { id: string; name: string; cover: string; description: string }
export interface Theme {
  background: string;
  background_style: 'solid' | 'gradient' | 'glow';
  text: string;
  accent: string;
  font: 'sans' | 'serif' | 'mono';
  layout: 'grid' | 'masonry' | 'uniform' | 'large';
  radius: number;
  border: boolean;
  panel_style: 'classic' | 'framed' | 'open';
  header: 'classic' | 'centered' | 'minimal';
  avatar_shape: 'circle' | 'rounded' | 'square';
  banner_fit: 'cover' | 'contain';
  banner_height: 'classic' | 'compact' | 'tall' | 'hidden';
  banner_x: number;
  banner_y: number;
  pattern: 'none' | 'dots' | 'grid' | 'paper';
  background_opacity: number;
  gap: number;
  hide_titles: boolean;
}
export interface ProfileLink { label: string; url: string }
export interface Settings {
  name: string; bio: string; tags: string[]; status: '' | 'commissions' | 'personal' | 'collab'; avatar: string; banner: string; background_image: string;
  pinned: string; sections: Section[]; blocks: string[]; theme: Theme;
  tagline: string; links: ProfileLink[]; hidden_blocks: string[];
}
export interface Profile { id: string; username: string; settings: Settings; followers: number; following: number; posts: number; followed: boolean }
export interface Comment {
  id: string;
  author: Person;
  body: string;
  created_at: string;
  reply_to?: Pick<Comment, 'id' | 'author' | 'body'> | null;
}
export interface ContestFile { id: string; name: string; mime: string; size: number }
export type EventKind = 'classic' | 'palette' | 'music' | 'dtiys';
export interface Contest { id: string; author: Person; title: string; task: string; ends_at: string; entries: number; ended: boolean; winner: string; files: ContestFile[]; kind: EventKind; palette: string[]; track_url: string }
export interface Page<T> { items: T[]; next: string }
export function updateReaction(items: Post[], changed: Post, savedOnly = false): Post[] {
  return items.filter(post => !(savedOnly && post.id === changed.id && !changed.saved)).map(post => post.id === changed.id ? { ...post, likes: changed.likes, liked: changed.liked, saved: changed.saved, comments: changed.comments } : post);
}
export const artPath = '/apps/art';
export const splitTags = (text: string) => [...new Set(text.split(/[\s,#]+/u).map(tag => tag.toLowerCase()).filter(Boolean))];
export const completeTag = (text: string, tag: string) => text.replace(/[^,\s]*$/u, `#${tag} `);

export function artworkTone(pixels: Uint8ClampedArray): string | undefined {
  const hues = Array.from({ length: 12 }, () => ({ weight: 0, red: 0, green: 0, blue: 0 }));

  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const red = pixels[index]!;
    const green = pixels[index + 1]!;
    const blue = pixels[index + 2]!;
    const alpha = pixels[index + 3]!;
    const max = Math.max(red, green, blue);
    const chroma = max - Math.min(red, green, blue);
    if (!alpha || chroma < 12) continue;

    let hue: number;
    if (max === red) hue = (green - blue) / chroma;
    else if (max === green) hue = 2 + (blue - red) / chroma;
    else hue = 4 + (red - green) / chroma;
    const bucketIndex = Math.round(hue * hues.length / 6);
    const bucket = hues[(bucketIndex + hues.length) % hues.length]!;
    const weight = alpha * chroma;
    bucket.weight += weight;
    bucket.red += red * weight;
    bucket.green += green * weight;
    bucket.blue += blue * weight;
  }

  const dominant = hues.reduce((best, bucket) => bucket.weight > best.weight ? bucket : best);
  if (!dominant.weight) return undefined;
  const channels = [dominant.red, dominant.green, dominant.blue].map(value => Math.round(value / dominant.weight));
  return `rgb(${channels.join(', ')})`;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * channels[0]! + .7152 * channels[1]! + .0722 * channels[2]!;
}
export const buttonText = (hex: string): string => luminance(hex) > .179 ? '#000000' : '#ffffff';
export function contrast(first: string, second: string): number {
  const a = luminance(first) + .05;
  const b = luminance(second) + .05;
  return Math.max(a, b) / Math.min(a, b);
}
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items]; const [item] = next.splice(from, 1); next.splice(to, 0, item!); return next;
}
export function coverFirst(pictures: Picture[], id: string): Picture[] {
  return [...pictures.filter(p => p.id === id), ...pictures.filter(p => p.id !== id)];
}
export const defaultTheme: Theme = {
  background: '#f6f3ed', text: '#292822', accent: '#2481cc', font: 'sans', layout: 'grid', radius: 16, border: false,
  header: 'classic', avatar_shape: 'circle', banner_fit: 'cover', banner_x: 50, banner_y: 50, pattern: 'none',
  background_opacity: 22, gap: 14, hide_titles: false, background_style: 'solid', panel_style: 'classic', banner_height: 'classic',
};
export const presets = {
  sketchbook: { ...defaultTheme, pattern: 'paper', font: 'serif', layout: 'masonry', accent: '#9c5139' },
  dark: { ...defaultTheme, background: '#181a20', text: '#f4f3ef', accent: '#95beef', layout: 'large', radius: 6, header: 'minimal' },
  blueprint: { ...defaultTheme, background: '#142e4b', text: '#ecf6ff', accent: '#99dbff', font: 'mono', pattern: 'grid', avatar_shape: 'rounded', layout: 'uniform', radius: 6, border: true },
  rose: { ...defaultTheme, background: '#f7e7e4', text: '#422731', accent: '#a44365', font: 'serif', header: 'centered', pattern: 'dots', layout: 'masonry', radius: 24 },
  studio: { ...defaultTheme, background: '#f8f8f5', text: '#20211f', accent: '#303a2c', header: 'minimal', avatar_shape: 'square', layout: 'uniform', radius: 2, hide_titles: true, gap: 12, border: true },
  midnight: {
    ...defaultTheme, background: '#1b142d', text: '#f8efff', accent: '#c994ff', background_style: 'glow',
    panel_style: 'framed', banner_height: 'tall', header: 'centered', avatar_shape: 'rounded', radius: 22,
  },
  atelier: {
    ...defaultTheme, background: '#f7eee4', text: '#342722', accent: '#a45042', background_style: 'gradient',
    panel_style: 'open', banner_height: 'compact', font: 'serif', layout: 'masonry', radius: 12, pattern: 'paper',
  },
} satisfies Record<string, Theme>;

export function editableSettings(settings: Settings): Settings {
  return {
    ...settings,
    tagline: settings.tagline ?? '',
    links: settings.links ?? [],
    hidden_blocks: settings.hidden_blocks ?? [],
    blocks: settings.blocks.includes('links') ? settings.blocks : [...settings.blocks, 'links'],
    theme: { ...defaultTheme, ...settings.theme },
  };
}
