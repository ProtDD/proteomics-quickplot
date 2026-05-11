import { BarChartOutlined } from '@ant-design/icons'
import { Layout, Menu, theme } from 'antd'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import QuickPlotPage from './pages/QuickPlotPage'

const { Header, Content, Sider } = Layout

function Shell() {
  const { token } = theme.useToken()
  const location = useLocation()

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider breakpoint="lg" collapsedWidth={0} width={220} theme="light" style={{ borderRight: `1px solid ${token.colorBorderSecondary}` }}>
        <div style={{ padding: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChartOutlined />
          Quick Plot
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname === '/' ? '/quick-plot' : location.pathname]}
          items={[
            {
              key: '/quick-plot',
              label: <Link to="/quick-plot">快速作图</Link>,
            },
          ]}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            padding: '0 24px',
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            lineHeight: '64px',
            fontSize: 16,
            fontWeight: 600,
          }}
        >
          蛋白质组学 Quick Plot 在线分析平台
        </Header>
        <Content style={{ padding: 24, maxWidth: 1280, margin: '0 auto', width: '100%' }}>
          <Routes>
            <Route path="/" element={<Navigate to="/quick-plot" replace />} />
            <Route path="/quick-plot" element={<QuickPlotPage />} />
            <Route path="*" element={<Navigate to="/quick-plot" replace />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  )
}

export default function App() {
  return <Shell />
}
