import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  authLogin,
  authMe,
  authRegister,
  getStoredToken,
  setStoredToken,
  type AuthUser,
  type RegisterPayload,
} from '../lib/authApi'

type AuthContextValue = {
  token: string | null
  user: AuthUser | null
  loading: boolean
  login: (login: string, password: string) => Promise<void>
  register: (payload: RegisterPayload) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken())
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    const t = getStoredToken()
    setToken(t)
    if (!t) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const u = await authMe(t)
      setUser(u)
    } catch {
      setStoredToken(null)
      setToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshUser()
  }, [refreshUser])

  const login = useCallback(async (loginStr: string, password: string) => {
    const out = await authLogin(loginStr, password)
    setStoredToken(out.access_token)
    setToken(out.access_token)
    setUser(out.user)
  }, [])

  const register = useCallback(async (payload: RegisterPayload) => {
    const out = await authRegister(payload)
    setStoredToken(out.access_token)
    setToken(out.access_token)
    setUser(out.user)
  }, [])

  const logout = useCallback(() => {
    setStoredToken(null)
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ token, user, loading, login, register, logout, refreshUser }),
    [token, user, loading, login, register, logout, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
