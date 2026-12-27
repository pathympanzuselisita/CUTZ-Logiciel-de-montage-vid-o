/** The sound library: real recordings released under CC0 1.0 (public domain). Author and origin of each one are kept in sounds.json. */
import list from '../../assets/sounds/sounds.json';
export interface Sound { id: string; fr: string; en: string; cat: string; mood?: string; dur: number; bpm?: number; author: string; title?: string; src: string }
export const SOUNDS = list as Sound[];
export const MUSIC = SOUNDS.filter(s => s.cat === 'music'), SFX = SOUNDS.filter(s => s.cat !== 'music');
export const MOODS: Record<string, [string, string]> = { up: ['Entraînant', 'Upbeat'], chill: ['Détente', 'Chill'], funk: ['Funk', 'Funk'], electro: ['Électro', 'Electronic'], epic: ['Épique', 'Epic'], soft: ['Émotion', 'Emotional'], fun: ['Comique', 'Funny'], world: ['Folk et monde', 'Folk and world'], dark: ['Sombre', 'Dark'] };
