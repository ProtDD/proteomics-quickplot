import { Result, Spin } from 'antd'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthContext'
import type { ReactNode } from 'react'

export default function AdminRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 64 }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!user) {
    return null
  }

  if (!user.is_admin) {
    return (
      <Result
        status="403"
        title="需要管理员权限"
        subTitle="仅管理员可访问用户管理。"
        extra={
          <Link to="/quick-plot">返回快速作图</Link>
        }
      />
    )
  }

  return children
}
