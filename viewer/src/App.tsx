import { Route, Switch } from 'wouter'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppHeader } from '@/components/app-header'
import { AppSidebar } from '@/components/app-sidebar'
import { PreviewProvider } from '@/components/preview'
import { EmptyState } from '@/components/file-browser'
import { SettingsProvider } from '@/lib/settings'
import { HomePage } from '@/pages/home-page'
import { ProjectPage } from '@/pages/project-page'
import { RevisionPage } from '@/pages/revision-page'
import { FilePage } from '@/pages/file-page'
import { ComparePage } from '@/pages/compare-page'

export default function App() {
  return (
    <SettingsProvider>
      <TooltipProvider>
        <PreviewProvider>
          <SidebarProvider>
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <AppHeader />
              <main className="flex min-h-0 flex-1 flex-col">
                <Switch>
                  <Route path="/" component={HomePage} />
                  <Route path="/p/:product/:project" component={ProjectPage} />
                  <Route path="/p/:product/:project/:rev" component={RevisionPage} />
                  <Route path="/f/*" component={FilePage} />
                  <Route path="/compare" component={ComparePage} />
                  <Route>
                    <div className="p-6">
                      <EmptyState text="Page not found." />
                    </div>
                  </Route>
                </Switch>
              </main>
            </SidebarInset>
          </SidebarProvider>
        </PreviewProvider>
      </TooltipProvider>
    </SettingsProvider>
  )
}
