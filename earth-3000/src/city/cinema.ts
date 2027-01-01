/** Venus Cinema: the building it uses, who greets you, and what is on. Every film must suit all ages and come from its maker's own YouTube channel. */
export const CINEMA = 'vc-ab1ea361', CINEMA_HOST = 'venus-cinema'
export interface Film { screen: string; video: string; title: string; by: string; about: string }
export const FILMS: Film[] = [
  { screen: 'Screen one', video: 'gPENs56vfYk', title: 'Dogwalk, the trailer', by: 'Blender Studio', about: 'A big, gentle dog goes for a walk in the snow.' },
  { screen: 'Screen two', video: 'u9lj-c29dxI', title: 'Wing It!', by: 'Blender Studio', about: 'A cat and a dog build a rocket. A short cartoon.' },
]
/** YouTube's own player, in the version that sets no tracking cookies until you press play. Related videos stay on the same channel. */
export const player = (video: string) => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video)}?autoplay=1&rel=0&playsinline=1`
