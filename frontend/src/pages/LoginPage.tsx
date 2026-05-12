import { BankOutlined, IdcardOutlined, LockOutlined, MailOutlined, PhoneOutlined, UserOutlined } from '@ant-design/icons'
import { Button, Card, Form, Input, Tabs, Typography, message } from 'antd'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

const { Title, Paragraph, Text } = Typography

export default function LoginPage() {
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const from = params.get('from') || '/tasks'
  const [busy, setBusy] = useState(false)

  const onLogin = async (v: { login: string; password: string }) => {
    setBusy(true)
    try {
      await login(v.login.trim(), v.password)
      message.success('登录成功')
      navigate(from.startsWith('/') ? from : '/tasks', { replace: true })
    } catch (e) {
      message.error(e instanceof Error ? e.message : '登录失败')
    } finally {
      setBusy(false)
    }
  }

  const onRegister = async (v: {
    username: string
    email: string
    password: string
    phone: string
    organization: string
    real_name?: string
    job_title?: string
  }) => {
    setBusy(true)
    try {
      await register({
        username: v.username.trim(),
        email: v.email.trim(),
        password: v.password,
        phone: v.phone.trim().replace(/\s+/g, ''),
        organization: v.organization.trim(),
        real_name: v.real_name?.trim(),
        job_title: v.job_title?.trim(),
      })
      message.success('注册并登录成功')
      navigate(from.startsWith('/') ? from : '/tasks', { replace: true })
    } catch (e) {
      message.error(e instanceof Error ? e.message : '注册失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ maxWidth: 520, margin: '48px auto', padding: '0 16px' }}>
      <Title level={3} style={{ textAlign: 'center' }}>
        用户登录
      </Title>
      <Paragraph type="secondary" style={{ textAlign: 'center' }}>
        普通用户须使用<strong>邮箱</strong>完成注册（含手机、单位等信息）。登录时可填<strong>用户名</strong>或<strong>注册邮箱</strong>。首次部署默认管理员见环境变量{' '}
        <Text code>ADMIN_INITIAL_USERNAME</Text> / <Text code>ADMIN_INITIAL_PASSWORD</Text> /{' '}
        <Text code>ADMIN_INITIAL_EMAIL</Text>（可选）。
      </Paragraph>
      <Card>
        <Tabs
          items={[
            {
              key: 'login',
              label: '登录',
              children: (
                <Form layout="vertical" onFinish={(v) => void onLogin(v)} disabled={busy}>
                  <Form.Item
                    name="login"
                    label="用户名或邮箱"
                    rules={[{ required: true, message: '请输入用户名或注册邮箱' }]}
                  >
                    <Input prefix={<UserOutlined />} autoComplete="username" placeholder="用户名或注册邮箱" />
                  </Form.Item>
                  <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
                    <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
                  </Form.Item>
                  <Form.Item>
                    <Button type="primary" htmlType="submit" block loading={busy}>
                      登录
                    </Button>
                  </Form.Item>
                </Form>
              ),
            },
            {
              key: 'register',
              label: '注册',
              children: (
                <Form layout="vertical" onFinish={(v) => void onRegister(v)} disabled={busy}>
                  <Form.Item
                    name="username"
                    label="用户名"
                    rules={[
                      { required: true, message: '请输入用户名' },
                      { min: 2, message: '至少 2 个字符' },
                    ]}
                  >
                    <Input prefix={<UserOutlined />} autoComplete="username" />
                  </Form.Item>
                  <Form.Item
                    name="email"
                    label="邮箱"
                    rules={[
                      { required: true, message: '请输入邮箱' },
                      { type: 'email', message: '邮箱格式不正确' },
                    ]}
                  >
                    <Input prefix={<MailOutlined />} autoComplete="email" />
                  </Form.Item>
                  <Form.Item
                    name="phone"
                    label="手机号"
                    rules={[
                      { required: true, message: '请输入手机号' },
                      { pattern: /^1[3-9]\d{9}$/, message: '请输入 11 位中国大陆手机号（1 开头）' },
                    ]}
                  >
                    <Input prefix={<PhoneOutlined />} maxLength={11} placeholder="11 位手机号" />
                  </Form.Item>
                  <Form.Item
                    name="organization"
                    label="单位 / 机构"
                    rules={[
                      { required: true, message: '请填写单位或机构全称' },
                      { min: 2, message: '至少 2 个字符' },
                    ]}
                  >
                    <Input prefix={<BankOutlined />} placeholder="所在高校、医院、公司等" />
                  </Form.Item>
                  <Form.Item name="real_name" label="真实姓名（选填）">
                    <Input prefix={<IdcardOutlined />} placeholder="选填" />
                  </Form.Item>
                  <Form.Item name="job_title" label="职务（选填）">
                    <Input placeholder="如：助理研究员、研究生" />
                  </Form.Item>
                  <Form.Item
                    name="password"
                    label="密码"
                    rules={[
                      { required: true, message: '请输入密码' },
                      { min: 6, message: '至少 6 个字符' },
                    ]}
                  >
                    <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
                  </Form.Item>
                  <Form.Item>
                    <Button type="primary" htmlType="submit" block loading={busy}>
                      注册并登录
                    </Button>
                  </Form.Item>
                </Form>
              ),
            },
          ]}
        />
      </Card>
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Link to="/quick-plot">返回快速作图</Link>
      </div>
    </div>
  )
}
