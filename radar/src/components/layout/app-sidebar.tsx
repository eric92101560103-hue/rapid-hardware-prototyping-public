import { useLayout } from '@/context/layout-provider'
import {
  Sidebar,
  SidebarContent,
  SidebarHeader, SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuItem, SidebarMenuButton,
  SidebarRail,
} from '@/components/ui/sidebar'
// import { AppTitle } from './app-title'
import { sidebarData } from './data/sidebar-data'
import { NavGroup } from './nav-group'
import { TeamSwitcher } from './team-switcher'

export function AppSidebar({ home = false }: { home?: boolean }) {
  const { collapsible, variant } = useLayout()
  return (
    <Sidebar collapsible={collapsible} variant={variant}>
      <SidebarHeader>
        <TeamSwitcher teams={sidebarData.teams} />

        {/* Replace <TeamSwitch /> with the following <AppTitle />
         /* if you want to use the normal app title instead of TeamSwitch dropdown */}
        {/* <AppTitle /> */}
      </SidebarHeader>
      <SidebarContent>
        {sidebarData.navGroups.map((props) => (
          <NavGroup key={props.title} {...props} />
        ))}
        {home && <SidebarGroup><SidebarGroupLabel>首頁區段</SidebarGroupLabel><SidebarMenu>
          {Object.entries({todo:'待你處理',funnel:'選品漏斗',materials:'素材任務'}).map(([id,label]) =>
            <SidebarMenuItem key={id}><SidebarMenuButton onClick={() => (id==='funnel' && document.getElementById('batch-progress') || document.getElementById('status-'+id))?.scrollIntoView({block:'start'})}>{label}</SidebarMenuButton></SidebarMenuItem>)}
        </SidebarMenu></SidebarGroup>}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
