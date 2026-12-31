import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import css from '../styles.css?url'
export const Route = createRootRoute({
  head: () => ({ meta: [{ charSet: 'utf-8' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }, { title: 'Earth 3000: Venus City' }, { name: 'description', content: 'Arrive from space and explore Venus City, an island metropolis shaped by Nairobi.' }], links: [{ rel: 'stylesheet', href: css }, { rel: 'icon', href: '/icon.svg' }] }),
  component: () => <html lang="en"><head><HeadContent /></head><body><Outlet /><Scripts /></body></html>,
  notFoundComponent: () => <p>That page does not exist. <a href="/">Go to Venus City</a></p>,
})
