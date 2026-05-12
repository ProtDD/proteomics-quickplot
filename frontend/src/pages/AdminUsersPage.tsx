import { DeleteOutlined, EditOutlined, KeyOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import {
  adminDeleteUser,
  adminFetchUsers,
  adminPatchUser,
  adminResetUserPassword,
  type AdminUserRow,
} from '../lib/authApi'

const { Paragraph, Text, Title } = Typography

export default function AdminUsersPage() {
  const { token } = useAuth()
  const [rows, setRows] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [q, setQ] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [loading, setLoading] = useState(false)

  const [editOpen, setEditOpen] = useState(false)
  const [editing, setEditing] = useState<AdminUserRow | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [form] = Form.useForm<{
    username: string
    email: string
    phone: string
    organization: string
    real_name: string
    job_title: string
    is_admin: boolean
  }>()

  const [pwdOpen, setPwdOpen] = useState(false)
  const [pwdUser, setPwdUser] = useState<AdminUserRow | null>(null)
  const [pwdSubmitting, setPwdSubmitting] = useState(false)
  const [pwdForm] = Form.useForm<{ password: string; password2: string }>()

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    try {
      const off = (page - 1) * pageSize
      const data = await adminFetchUsers(token, { limit: pageSize, offset: off, q: q || undefined })
      setRows(data.items)
      setTotal(data.total)
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [token, page, pageSize, q])

  useEffect(() => {
    void load()
  }, [load])

  const openEdit = (r: AdminUserRow) => {
    setEditing(r)
    form.setFieldsValue({
      username: r.username,
      email: r.email ?? '',
      phone: r.phone ?? '',
      organization: r.organization ?? '',
      real_name: r.real_name ?? '',
      job_title: r.job_title ?? '',
      is_admin: r.is_admin,
    })
    setEditOpen(true)
  }

  const submitEdit = async () => {
    if (!token || !editing) return
    try {
      const v = await form.validateFields()
      setEditSubmitting(true)
      await adminPatchUser(token, editing.id, {
        username: v.username.trim(),
        email: v.email.trim(),
        phone: v.phone.trim(),
        organization: v.organization.trim(),
        real_name: v.real_name.trim(),
        job_title: v.job_title.trim(),
        is_admin: v.is_admin,
      })
      message.success('已保存')
      setEditOpen(false)
      void load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(e instanceof Error ? e.message : '保存失败')
    } finally {
      setEditSubmitting(false)
    }
  }

  const openPwd = (r: AdminUserRow) => {
    setPwdUser(r)
    pwdForm.resetFields()
    setPwdOpen(true)
  }

  const submitPwd = async () => {
    if (!token || !pwdUser) return
    try {
      const v = await pwdForm.validateFields()
      if (v.password !== v.password2) {
        message.error('两次输入的密码不一致')
        return
      }
      setPwdSubmitting(true)
      await adminResetUserPassword(token, pwdUser.id, v.password)
      message.success('密码已重置')
      setPwdOpen(false)
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(e instanceof Error ? e.message : '重置失败')
    } finally {
      setPwdSubmitting(false)
    }
  }

  const onDelete = async (r: AdminUserRow) => {
    if (!token) return
    try {
      await adminDeleteUser(token, r.id)
      message.success('已删除用户')
      void load()
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败')
    }
  }

  const columns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 70 },
    { title: '用户名', dataIndex: 'username', key: 'username', width: 140 },
    {
      title: '管理员',
      dataIndex: 'is_admin',
      key: 'is_admin',
      width: 90,
      render: (a: boolean) => (a ? <Tag color="blue">是</Tag> : <Tag>否</Tag>),
    },
    {
      title: '邮箱',
      dataIndex: 'email',
      key: 'email',
      ellipsis: true,
      render: (em: string | null | undefined) => (
        <Text ellipsis={{ tooltip: em ?? '' }}>{em || '—'}</Text>
      ),
    },
    { title: '手机', dataIndex: 'phone', key: 'phone', width: 120 },
    {
      title: '单位',
      dataIndex: 'organization',
      key: 'organization',
      ellipsis: true,
      render: (o: string | null | undefined) => (
        <Text type="secondary" ellipsis={{ tooltip: o ?? '' }}>
          {o || '—'}
        </Text>
      ),
    },
    { title: '注册时间', dataIndex: 'created_at', key: 'created_at', width: 180 },
    {
      title: '操作',
      key: 'act',
      width: 220,
      fixed: 'right' as const,
      render: (_: unknown, r: AdminUserRow) => (
        <Space size="small" wrap>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>
            编辑
          </Button>
          <Button type="link" size="small" icon={<KeyOutlined />} onClick={() => openPwd(r)}>
            重置密码
          </Button>
          <Popconfirm title={`确定删除用户「${r.username}」？其任务记录将一并删除。`} onConfirm={() => void onDelete(r)}>
            <Button type="link" size="small" danger icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Title level={4} style={{ marginTop: 0 }}>
          用户管理
        </Title>
        <Paragraph type="secondary">
          查看与维护平台账号：编辑资料、调整管理员、重置密码或删除用户（删除后其任务一并清除）。
        </Paragraph>
      </div>
      <Card
        size="small"
        extra={
          <Space>
            <Input.Search
              allowClear
              placeholder="搜索用户名、邮箱、单位、姓名、ID"
              style={{ width: 280 }}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onSearch={(v) => {
                setPage(1)
                setQ(v.trim())
              }}
              enterButton={<SearchOutlined />}
            />
            <Button icon={<ReloadOutlined />} size="small" onClick={() => void load()} loading={loading}>
              刷新
            </Button>
          </Space>
        }
      >
        <Table<AdminUserRow>
          rowKey="id"
          loading={loading}
          dataSource={rows}
          columns={columns}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (t) => `共 ${t} 人`,
            onChange: (p, ps) => {
              setPage(p)
              setPageSize(ps)
            },
          }}
        />
      </Card>

      <Modal
        title={editing ? `编辑用户：${editing.username}` : '编辑用户'}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={() => void submitEdit()}
        confirmLoading={editSubmitting}
        destroyOnHidden
        width={520}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }]}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="phone" label="手机" rules={[{ required: true, message: '请输入手机号' }]}>
            <Input placeholder="11 位手机号或 -" autoComplete="off" />
          </Form.Item>
          <Form.Item name="organization" label="单位 / 机构" rules={[{ required: true, message: '请输入单位' }]}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="real_name" label="真实姓名">
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="job_title" label="职务">
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="is_admin" label="管理员" valuePropName="checked">
            <Switch checkedChildren="是" unCheckedChildren="否" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={pwdUser ? `重置密码：${pwdUser.username}` : '重置密码'}
        open={pwdOpen}
        onCancel={() => setPwdOpen(false)}
        onOk={() => void submitPwd()}
        confirmLoading={pwdSubmitting}
        destroyOnHidden
      >
        <Form form={pwdForm} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item
            name="password"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '至少 6 位' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="password2"
            label="确认新密码"
            rules={[
              { required: true, message: '请再次输入' },
              { min: 6, message: '至少 6 位' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  )
}
