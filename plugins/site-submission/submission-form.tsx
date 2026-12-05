"use client"

import { useState, useMemo, useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { useTranslations } from "next-intl"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { submitSite, getSubmissionCategories } from "./actions"
import type { SubmitSiteErrorCode } from "./constants"

export interface SubmissionCategory {
  id: string
  name: string
  slug: string
}

interface SubmissionFormProps {
  initialValues?: {
    name: string
    url: string
    description: string
  }
  onCancel: () => void
  onSubmitted: () => void
}

export function SubmissionForm({ initialValues, onCancel, onSubmitted }: SubmissionFormProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [categories, setCategories] = useState<SubmissionCategory[]>([])
  const t = useTranslations("plugins.siteSubmission")

  // 校验消息跟随当前语言，schema 在组件内按语言重建
  const formSchema = useMemo(
    () =>
      z.object({
        name: z.string().min(1, t("nameRequired")).max(50, t("nameMax")),
        url: z.string().min(1, t("urlRequired")).url(t("urlInvalid")),
        description: z
          .string()
          .min(1, t("descRequired"))
          .max(200, t("descMax")),
        categoryId: z.string().min(1, t("categoryRequired")),
        submitterContact: z
          .string()
          .max(100, t("contactMax"))
          .optional(),
      }),
    [t]
  )

  type FormValues = z.infer<typeof formSchema>

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: initialValues?.name ?? "",
      url: initialValues?.url ?? "",
      description: initialValues?.description ?? "",
      categoryId: "",
      submitterContact: "",
    },
  })

  useEffect(() => {
    let cancelled = false

    getSubmissionCategories().then((result) => {
      if (!cancelled) {
        setCategories(result)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  function resolveError(code: SubmitSiteErrorCode, maxPerDay?: number): string {
    if (code === "RATE_LIMITED") {
      return t(`errors.${code}`, { count: maxPerDay ?? 3 })
    }
    return t(`errors.${code}`)
  }

  async function onSubmit(values: FormValues) {
    setIsSubmitting(true)
    try {
      const result = await submitSite({
        ...values,
      })

      if (result.success) {
        toast.success(t("success"))
        onSubmitted()
      } else {
        toast.error(resolveError(result.code, "maxPerDay" in result ? result.maxPerDay : undefined))
      }
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
    } catch (error) {
      toast.error(t("retry"))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 animate-fade-in">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("nameLabel")}</FormLabel>
              <FormControl>
                <Input placeholder={t("namePlaceholder")} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="url"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("urlLabel")}</FormLabel>
              <FormControl>
                <Input placeholder="https://github.com" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("descLabel")}</FormLabel>
              <FormControl>
                <Textarea
                  placeholder={t("descPlaceholder")}
                  className="resize-none"
                  rows={3}
                  {...field}
                />
              </FormControl>
              <FormDescription className="text-xs">
                {t("charCount", { count: field.value.length })}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("categoryLabel")}</FormLabel>
              <Select onValueChange={field.onChange} defaultValue={field.value}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t("categoryPlaceholder")} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="submitterContact"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("contactLabel")}</FormLabel>
              <FormControl>
                <Input placeholder={t("contactPlaceholder")} {...field} />
              </FormControl>
              <FormDescription className="text-xs">
                {t("contactHint")}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-2 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={isSubmitting} className="transition-all duration-200 active:scale-[0.97]">
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("submit")}
          </Button>
        </div>
      </form>
    </Form>
  )
}
