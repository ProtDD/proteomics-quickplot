import { EyeOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Space, Switch, Table, Tag, Typography, message } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { fetchTaskList, type TaskSummary } from '../lib/authApi'

const { Paragraph, Text } = Typography

export default function TasksPage() {
  const { token, user } = useAuth()
  const [adminViewAll, setAdminViewAll] = useState(true)
  const [rows, setRows] = useState<TaskSummary[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const admin = Boolean(user?.is_admin && adminViewAll)
      const data = await fetchTaskList(token, admin)
      setRows(data)
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [token, user?.is_admin, adminViewAll])

  useEffect(() => {
    void load()
  }, [load])

  const columns = [
    { title: '时间', dataIndex: 'created_at', key: 'created_at', width: 180 },
    ...(user?.is_admin && adminViewAll ? [{ title: '用户', dataIndex: 'username', key: 'username', width: 120 }] : []),
    { title: '类型', dataIndex: 'kind', key: 'kind', width: 140, render: (k: string) => <Tag>{k}</Tag> },
    { title: '引擎', dataIndex: 'engine', key: 'engine', width: 90 },
    {
      title: '分组（结果）',
      key: 'grp',
      render: (_: unknown, r: TaskSummary) => (
        <span>
          {r.reference_group ?? '—'} / {r.comparison_group ?? '—'}
        </span>
      ),
    },
    {
      title: '文件',
      key: 'files',
      ellipsis: true,
      render: (_: unknown, r: TaskSummary) => (
        <Text type="secondary" ellipsis>
          {(r.expression_filename ?? '') + ' · ' + (r.groups_filename ?? '')}
        </Text>
      ),
    },
    {
      title: '操作',
      key: 'act',
      width: 100,
      render: (_: unknown, r: TaskSummary) => (
        <Link to={`/quick-analysis/de-two-group?view=${encodeURIComponent(r.id)}`}>
          <Button type="link" size="small" icon={<EyeOutlined />}>
            查看
          </Button>
        </Link>
      ),
    },
  ]

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          任务记录
        </Typography.Title>
        <Paragraph type="secondary">
          每次完成的「差异表达分析（两组）」会保存一条任务。普通用户仅见本人任务；管理员可查看全部用户任务。
        </Paragraph>
        {user?.is_admin && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={
              <Space>
                <span>管理员视图</span>
                <Switch checked={adminViewAll} onChange={setAdminViewAll} checkedChildren="全部用户" unCheckedChildren="仅自己" />
              </Space>
            }
          />
        )}
      </div>
      <Card
        size="small"
        extra={
          <Button icon={<ReloadOutlined />} size="small" onClick={() => void load()} loading={loading}>
            刷新
          </Button>
        }
      >
        <Table
          rowKey="id"
          loading={loading}
          dataSource={rows}
          columns={columns}
          pagination={{ pageSize: 15, showSizeChanger: true }}
          scroll={{ x: true }}
        />
      </Card>
    </Space>
  )
}
