import { Archive, Binoculars, FlaskConical, LayoutDashboard, ListTodo, Megaphone, Radar } from 'lucide-react'
import { type SidebarData } from '../types'

export const sidebarData: SidebarData = {
  user: { name: '示範工作區', email: '虛構資料', avatar: '' },
  teams: [{ name: '海外產品雷達', plan: '選品工作區', logo: Radar }],
  navGroups: [
    {
      title: '工作區',
      items: [
        { title: '狀態中心', url: '/', icon: LayoutDashboard },
        { title: '產品漏斗', url: '/products', icon: ListTodo },
        { title: '研究任務', url: '/runs', icon: FlaskConical },
        { title: '廣告素材', url: '/ad-creative', icon: Megaphone },
      ],
    },
    {
      title: '查閱',
      items: [
        { title: '觀察', url: '/observe', icon: Binoculars },
        { title: '封存', url: '/archive', icon: Archive },
      ],
    },
  ],
}
