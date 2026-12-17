"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

import { useAuth } from "@/components/auth-provider"
import { afterLogin } from "@/lib/auth-cookie"
import { LoginForm } from "@/components/login-form"
import { LanguageSwitch } from "@/components/language-provider"

export default function LoginPage() {
  const { user } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (user) router.replace(afterLogin(window.location.search))
  }, [user, router])

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 md:p-10">
      <div className="w-full max-w-sm">
        <LoginForm />
        <LanguageSwitch className="mx-auto mt-6 w-48" />
      </div>
    </div>
  )
}
