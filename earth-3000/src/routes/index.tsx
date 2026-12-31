import { ClientOnly, createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
const App = lazy(() => import('../ui/Gate')) // the 3D city only ever runs in the browser
const Wait = () => <div className="earth3000"><div className="start"><p className="over">Earth 3000</p><h1>Venus City</h1></div></div>
export const Route = createFileRoute('/')({ ssr: false, component: () => <ClientOnly fallback={<Wait />}><Suspense fallback={<Wait />}><App /></Suspense></ClientOnly> })
