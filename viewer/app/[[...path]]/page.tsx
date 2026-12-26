import { Viewer } from '~/components/viewer'

// One page for every address: the viewer does its own routing in the browser.
export const dynamic = 'force-static'

export default function Page() {
  return <Viewer />
}
