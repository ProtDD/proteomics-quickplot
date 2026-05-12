import { BarChartOutlined, ExperimentOutlined, LineChartOutlined, LogoutOutlined, TeamOutlined, UnorderedListOutlined, UserOutlined } from '@ant-design/icons'
import { Button, Layout, Menu, Space, theme, Typography } from 'antd'
import { useState } from 'react'
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import ProtectedRoute from './auth/ProtectedRoute'
import AdminRoute from './auth/AdminRoute'
import { useAuth } from './auth/AuthContext'
import AdminUsersPage from './pages/AdminUsersPage'
import DeTwoGroupPage from './pages/DeTwoGroupPage'
import LoginPage from './pages/LoginPage'
import QuickPlotPage from './pages/QuickPlotPage'
import TasksPage from './pages/TasksPage'

const { Header, Content, Sider } = Layout

function Shell() {
  const { token: antToken } = theme.useToken()
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout, loading } = useAuth()
  const [logoHover, setLogoHover] = useState(false)
  const [logoFocus, setLogoFocus] = useState(false)
  const logoActive = logoHover || logoFocus

  const path = location.pathname === '/' ? '/quick-plot' : location.pathname

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider breakpoint="lg" collapsedWidth={0} width={220} theme="light" style={{ borderRight: `1px solid ${antToken.colorBorderSecondary}` }}>
        <Link
          to="/quick-plot"
          title="返回首页"
          aria-label="ProteoFlash，返回首页"
          style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
        >
          <div
            style={{
              padding: 16,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              borderBottom: `1px solid ${antToken.colorBorderSecondary}`,
            }}
          >
            <BarChartOutlined style={{ fontSize: 20, color: antToken.colorPrimary }} />
            <Typography.Text
              strong
              style={{
                fontSize: 18,
                lineHeight: 1.2,
                letterSpacing: 0.45,
                color: antToken.colorPrimary,
                fontFamily: '"Segoe UI", system-ui, sans-serif',
                textShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
              }}
            >
              ProteoFlash
            </Typography.Text>
          </div>
        </Link>
        <Menu
          mode="inline"
          defaultOpenKeys={['menu-qa']}
          selectedKeys={[path]}
          items={[
            {
              key: '/quick-plot',
              label: (
                <span>
                  <LineChartOutlined style={{ marginRight: 8 }} />
                  <Link to="/quick-plot">快速作图</Link>
                </span>
              ),
            },
            {
              key: 'menu-qa',
              label: (
                <span>
                  <ExperimentOutlined style={{ marginRight: 8 }} />
                  快速分析
                </span>
              ),
              children: [
                {
                  key: '/quick-analysis/de-two-group',
                  label: <Link to="/quick-analysis/de-two-group">差异表达分析（两组）</Link>,
                },
              ],
            },
            {
              key: '/tasks',
              label: (
                <span>
                  <UnorderedListOutlined style={{ marginRight: 8 }} />
                  <Link to="/tasks">任务记录</Link>
                </span>
              ),
            },
            ...(user?.is_admin
              ? [
                  {
                    key: '/admin/users',
                    label: (
                      <span>
                        <TeamOutlined style={{ marginRight: 8 }} />
                        <Link to="/admin/users">用户管理</Link>
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            padding: '10px 24px',
            background: antToken.colorBgContainer,
            borderBottom: `1px solid ${antToken.colorBorderSecondary}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            lineHeight: 1.3,
            minHeight: 64,
            height: 'auto',
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 18,
            }}
          >
            <Link
              to="/quick-plot"
              title="返回首页"
              aria-label="返回首页（快速作图）"
              onMouseEnter={() => setLogoHover(true)}
              onMouseLeave={() => setLogoHover(false)}
              onFocus={() => setLogoFocus(true)}
              onBlur={() => setLogoFocus(false)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                padding: '10px 18px',
                borderRadius: 14,
                textDecoration: 'none',
                background: logoActive
                  ? `linear-gradient(155deg, ${antToken.colorPrimaryBg} 0%, ${antToken.colorBgContainer} 55%, ${antToken.colorPrimaryBg} 100%)`
                  : `linear-gradient(145deg, ${antToken.colorPrimaryBg} 0%, ${antToken.colorBgElevated} 100%)`,
                border: logoActive
                  ? `2px solid ${antToken.colorPrimary}`
                  : `1px solid ${antToken.colorBorderSecondary}`,
                boxShadow: logoActive
                  ? `0 8px 22px rgba(0, 0, 0, 0.12), 0 0 0 1px ${antToken.colorPrimary}33 inset`
                  : `0 3px 12px rgba(0, 0, 0, 0.08), inset 0 1px 0 ${antToken.colorBgContainer}`,
                outline: 'none',
                transform: logoActive ? 'translateY(-2px)' : 'none',
                transition: 'box-shadow 0.2s ease, border-color 0.2s ease, transform 0.2s ease, background 0.2s ease',
              }}
            >
              <img
                src="/ProteoFlash-logo.png"
                alt=""
                style={{
                  height: 56,
                  width: 'auto',
                  maxWidth: 240,
                  minWidth: 80,
                  objectFit: 'contain',
                  display: 'block',
                  filter: logoActive
                    ? 'drop-shadow(0 2px 4px rgba(0,0,0,0.12))'
                    : 'drop-shadow(0 1px 2px rgba(0,0,0,0.08))',
                  transition: 'filter 0.2s ease',
                }}
              />
            </Link>
            <div
              style={{
                width: 1,
                alignSelf: 'stretch',
                minHeight: 52,
                background: antToken.colorBorderSecondary,
                flexShrink: 0,
              }}
              aria-hidden
            />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'baseline',
                  columnGap: 10,
                  rowGap: 4,
                }}
              >
                <Typography.Text strong style={{ fontSize: 16, color: antToken.colorText }}>
                  蛋白质组学在线分析平台
                </Typography.Text>
                <Typography.Text
                  strong
                  style={{
                    fontSize: 17,
                    letterSpacing: 0.3,
                    color: antToken.colorPrimary,
                    fontFamily: '"Segoe UI", system-ui, sans-serif',
                  }}
                >
                  ProteoFlash
                </Typography.Text>
              </div>
              <Typography.Text
                type="secondary"
                style={{
                  display: 'block',
                  marginTop: 2,
                  fontSize: 13,
                  letterSpacing: 0.02,
                  fontFamily: 'Georgia, "Noto Serif", "Times New Roman", serif',
                  fontStyle: 'italic',
                }}
              >
                {'\u201CFrom Data to Insight in a Flash\u201D'}
              </Typography.Text>
            </div>
          </div>
          <Space style={{ flexShrink: 0 }}>
            {!loading && !user && (
              <Link to={`/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
                <Button type="primary" icon={<UserOutlined />}>
                  登录
                </Button>
              </Link>
            )}
            {!loading && user && (
              <>
                <div style={{ textAlign: 'right', lineHeight: 1.35 }}>
                  <Typography.Text type="secondary" style={{ display: 'block' }}>
                    <UserOutlined style={{ marginRight: 6 }} />
                    {user.username}
                    {user.is_admin ? '（管理员）' : ''}
                  </Typography.Text>
                  {user.email && !user.email.endsWith('@migrated.local') && (
                    <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                      {user.email}
                    </Typography.Text>
                  )}
                </div>
                <Button icon={<LogoutOutlined />} onClick={() => { logout(); navigate('/quick-plot') }}>
                  退出
                </Button>
              </>
            )}
          </Space>
        </Header>
        <Content style={{ padding: 24, maxWidth: 1280, margin: '0 auto', width: '100%' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Shell />}>
        <Route path="/quick-plot" element={<QuickPlotPage />} />
        <Route
          path="/tasks"
          element={
            <ProtectedRoute>
              <TasksPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute>
              <AdminRoute>
                <AdminUsersPage />
              </AdminRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/quick-analysis/de-two-group"
          element={
            <ProtectedRoute>
              <DeTwoGroupPage />
            </ProtectedRoute>
          }
        />
        <Route path="/" element={<Navigate to="/quick-plot" replace />} />
        <Route path="*" element={<Navigate to="/quick-plot" replace />} />
      </Route>
    </Routes>
  )
}
