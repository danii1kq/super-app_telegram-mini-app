export interface Picture { id: string; width: number; height: number; position: number }
export interface Person { id: string; name: string; avatar: string; following: boolean }
export interface Post {
  id: string; author: Person; title: string; caption: string; tags: string[]; section: string; created_at: string;
  pictures: Picture[]; likes: number; comments: number; liked: boolean; saved: boolean; votes: number; voted: boolean;
}
export interface Section { id: string; name: string; cover: string }
export interface Theme { background: string; text: string; accent: string; font: 'sans' | 'serif' | 'mono'; layout: 'grid' | 'large'; radius: number; border: boolean }
export interface Settings {
  name: string; bio: string; tags: string[]; status: '' | 'commissions' | 'personal' | 'collab'; avatar: string; banner: string; background_image: string;
  pinned: string; sections: Section[]; blocks: string[]; theme: Theme;
}
export interface Profile { id: string; username: string; settings: Settings; followers: number; following: number; posts: number; followed: boolean }
export interface Comment { id: string; author: Person; body: string; created_at: string }
export interface Contest { id: string; author: Person; title: string; task: string; ends_at: string; entries: number; ended: boolean; winner: string }
export interface Page<T> { items: T[]; next: string }
export function updateReaction(items: Post[], changed: Post, savedOnly = false): Post[] {
  return items.filter(post => !(savedOnly && post.id === changed.id && !changed.saved)).map(post => post.id === changed.id ? { ...post, likes: changed.likes, liked: changed.liked, saved: changed.saved, comments: changed.comments } : post);
}
export const artPath = '/apps/art';
export const splitTags = (text: string) => [...new Set(text.split(/[\s,#]+/u).map(tag => tag.toLowerCase()).filter(Boolean))];
export const completeTag = (text: string, tag: string) => text.replace(/[^,\s]*$/u, `#${tag} `);
export function buttonText(hex: string): string {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const lightness = .2126 * channels[0]! + .7152 * channels[1]! + .0722 * channels[2]!;
  return lightness > .179 ? '#000000' : '#ffffff';
}
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items]; const [item] = next.splice(from, 1); next.splice(to, 0, item!); return next;
}
export function coverFirst(pictures: Picture[], id: string): Picture[] {
  return [...pictures.filter(p => p.id === id), ...pictures.filter(p => p.id !== id)];
}
export const presets: Record<string, Theme> = {
  sketchbook: { background: '#f6f3ed', text: '#292822', accent: '#2481cc', font: 'sans', layout: 'grid', radius: 16, border: false },
  dark: { background: '#181a20', text: '#f4f3ef', accent: '#95beef', font: 'sans', layout: 'large', radius: 4, border: false },
};
