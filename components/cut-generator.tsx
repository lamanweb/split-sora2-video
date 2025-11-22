"use client"

import type React from "react"
import { useState, useRef, useCallback, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Upload, Download, Loader2, Key, Eye, EyeOff, Plus, X } from "lucide-react"
import { translations, type Language } from "@/lib/translations"
import { mergeImages, type Orientation, type GridLayoutType } from "@/lib/image-merger"
import { GoogleGenerativeAI } from "@google/generative-ai"

interface CutGeneratorProps {
  language: Language
}

const API_KEY_STORAGE_KEY = "gemini_api_key"
const MAX_CUTS = 9
const DEFAULT_CUTS = 3

export default function CutGenerator({ language }: CutGeneratorProps) {
  const t = translations[language]
  const [apiKey, setApiKey] = useState<string>("")
  const [showApiKey, setShowApiKey] = useState(false)
  const [referenceImage, setReferenceImage] = useState<File | null>(null)
  const [referencePreview, setReferencePreview] = useState<string | null>(null)
  const [prompts, setPrompts] = useState<string[]>(["", "", ""]) // デフォルト3つ
  const [generatedImages, setGeneratedImages] = useState<string[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [orientation, setOrientation] = useState<Orientation>("portrait")
  const [layoutType, setLayoutType] = useState<GridLayoutType>("3x3")
  const [mergedCanvas, setMergedCanvas] = useState<HTMLCanvasElement | null>(null)
  
  const referenceInputRef = useRef<HTMLInputElement>(null)

  // ローカルストレージからAPIキーを読み込み
  useEffect(() => {
    const savedApiKey = localStorage.getItem(API_KEY_STORAGE_KEY)
    if (savedApiKey) {
      setApiKey(savedApiKey)
    }
  }, [])

  // APIキーを保存
  const handleSaveApiKey = useCallback(() => {
    if (apiKey.trim()) {
      localStorage.setItem(API_KEY_STORAGE_KEY, apiKey.trim())
      setError(null)
      // 保存成功メッセージ（簡易版、テスト環境ではalertが使えない場合があるため）
      if (typeof window !== 'undefined' && window.alert) {
        alert(t.apiKeySaved)
      }
    }
  }, [apiKey, t])

  // リファレンス画像を選択
  const handleReferenceSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file && file.type.startsWith("image/")) {
      setReferenceImage(file)
      setError(null)
      
      // プレビュー用のURLを生成
      const previewUrl = URL.createObjectURL(file)
      setReferencePreview(previewUrl)
    } else {
      setError(language === "ja" ? "画像ファイルを選択してください" : "Please select an image file")
    }
  }, [language])

  // プロンプトを更新
  const handlePromptChange = useCallback((index: number, value: string) => {
    setPrompts(prev => {
      const newPrompts = [...prev]
      newPrompts[index] = value
      return newPrompts
    })
  }, [])

  // プロンプトを追加
  const handleAddPrompt = useCallback(() => {
    if (prompts.length < MAX_CUTS) {
      setPrompts(prev => [...prev, ""])
    }
  }, [prompts.length])

  // プロンプトを削除
  const handleRemovePrompt = useCallback((index: number) => {
    if (prompts.length > 1) {
      setPrompts(prev => prev.filter((_, i) => i !== index))
    }
  }, [prompts.length])

  // 有効なプロンプトのみを取得
  const getValidPrompts = useCallback(() => {
    return prompts.filter(p => p.trim().length > 0)
  }, [prompts])

  // 画像生成
  const handleGenerate = useCallback(async () => {
    if (!apiKey.trim()) {
      setError(language === "ja" ? "APIキーを入力してください" : "Please enter API key")
      return
    }

    if (!referenceImage) {
      setError(language === "ja" ? "リファレンス画像を選択してください" : "Please select reference image")
      return
    }

    const validPrompts = getValidPrompts()
    if (validPrompts.length === 0) {
      setError(language === "ja" ? "少なくとも1つのプロンプトを入力してください" : "Please enter at least one prompt")
      return
    }

    if (validPrompts.length > MAX_CUTS) {
      setError(language === "ja" ? `最大${MAX_CUTS}つまでのプロンプトが入力できます` : `Maximum ${MAX_CUTS} prompts allowed`)
      return
    }

    setIsGenerating(true)
    setError(null)
    setProgress(0)
    setGeneratedImages([])

    try {
      // Gemini API初期化
      const genAI = new GoogleGenerativeAI(apiKey.trim())
      
      // 画像生成用のモデル（参照先リポジトリの実装に基づく）
      const model = genAI.getGenerativeModel({ 
        model: "gemini-3-pro-image-preview"
      })

      // リファレンス画像をBase64に変換
      const referenceBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = reader.result as string
          // data:image/...;base64, の部分を除去
          const base64Data = result.includes(",") ? result.split(",")[1] : result
          resolve(base64Data)
        }
        reader.onerror = reject
        reader.readAsDataURL(referenceImage)
      })

      // 各プロンプトで画像を生成
      const generatedImageData: string[] = []
      
      for (let index = 0; index < validPrompts.length; index++) {
        const prompt = validPrompts[index]
        try {
          // プロンプトを構築（リファレンス画像 + テキストプロンプト）
          const parts = [
            {
              inlineData: {
                mimeType: referenceImage.type || "image/png",
                data: referenceBase64,
              },
            },
            { text: prompt },
          ]

          // ストリーミングで画像を生成
          const result = await model.generateContent({
            contents: [{
              role: "user",
              parts: parts,
            }],
            generationConfig: {
              // 画像生成の設定（JavaScript版のAPIに合わせて調整が必要）
            },
          })

          // レスポンスから画像データを取得
          // Python版の実装を参考: chunk.candidates[0].content.parts[0].inline_data.data
          const response = result.response
          let imageData: string | null = null
          
          // ストリーミングレスポンスから画像データを抽出
          if (response.candidates && response.candidates.length > 0) {
            const candidate = response.candidates[0]
            if (candidate.content && candidate.content.parts) {
              for (const part of candidate.content.parts) {
                // inlineDataから画像データを取得
                if (part.inlineData && part.inlineData.data) {
                  imageData = part.inlineData.data
                  break
                }
              }
            }
          }

          if (!imageData) {
            // ストリーミングAPIを使用する場合の代替実装
            // JavaScript版ではストリーミングの実装が異なる可能性があるため、
            // まずは通常のgenerateContentを試し、必要に応じて調整
            throw new Error(
              language === "ja" 
                ? `画像${index + 1}の生成に失敗しました: レスポンスから画像データを取得できませんでした` 
                : `Failed to generate image ${index + 1}: Could not extract image data from response`
            )
          }

          // Base64データをdata URL形式に変換
          const mimeType = referenceImage.type || "image/png"
          const imageDataUrl = `data:${mimeType};base64,${imageData}`
          generatedImageData.push(imageDataUrl)
          
          setProgress(((index + 1) / validPrompts.length) * 100)
          
        } catch (err) {
          console.error(`Error generating image ${index + 1}:`, err)
          throw err
        }
      }

      setGeneratedImages(generatedImageData)
      
    } catch (err) {
      console.error("Generation error:", err)
      const errorMessage = err instanceof Error ? err.message : String(err)
      setError(
        language === "ja" 
          ? `画像生成に失敗しました: ${errorMessage}` 
          : `Failed to generate images: ${errorMessage}`
      )
    } finally {
      setIsGenerating(false)
    }
  }, [apiKey, referenceImage, getValidPrompts, language])

  // 生成された画像を統合
  useEffect(() => {
    if (generatedImages.length === 0) {
      setMergedCanvas(null)
      return
    }

    const mergeGeneratedImages = async () => {
      try {
        const imageElements = await Promise.all(
          generatedImages.map(async (imageUrl, index) => {
            return new Promise<{ img: HTMLImageElement; text: string; textPosition: "over" }>((resolve, reject) => {
              const img = new Image()
              img.onload = () => resolve({ img, text: String(index + 1), textPosition: "over" as const })
              img.onerror = reject
              // Base64データの場合は data:image/png;base64, プレフィックスを追加
              img.src = imageUrl.startsWith("data:") ? imageUrl : `data:image/png;base64,${imageUrl}`
            })
          })
        )

        const canvas = await mergeImages(imageElements, orientation, layoutType)
        setMergedCanvas(canvas)
      } catch (err) {
        console.error("Merge error:", err)
        setError(err instanceof Error ? err.message : String(err))
      }
    }

    mergeGeneratedImages()
  }, [generatedImages, orientation, layoutType])

  // ダウンロード
  const handleDownload = useCallback(() => {
    if (!mergedCanvas) return

    const link = document.createElement("a")
    const date = new Date()
    const dateStr = date.toISOString().replace(/[:.]/g, "-").slice(0, -5)
    link.download = `merged-cuts-${dateStr}.png`
    link.href = mergedCanvas.toDataURL("image/png")
    link.click()
  }, [mergedCanvas])

  // クリーンアップ
  useEffect(() => {
    return () => {
      if (referencePreview) {
        URL.revokeObjectURL(referencePreview)
      }
    }
  }, [referencePreview])

  return (
    <div className="space-y-6">
      {/* API Key Input */}
      <Card className="p-6">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-foreground block mb-2">
              {t.apiKeyLabel}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showApiKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={t.apiKeyPlaceholder}
                  className="w-full px-4 py-2 pr-10 border rounded-md bg-background text-foreground"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                  aria-label={showApiKey ? "Hide API key" : "Show API key"}
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <Button onClick={handleSaveApiKey} variant="outline">
                <Key className="w-4 h-4 mr-2" />
                {t.apiKeySave}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {t.apiKeyHint}
            </p>
          </div>
        </div>
      </Card>

      {/* Reference Image Upload */}
      <Card className="p-6">
        <label className="text-sm font-semibold text-foreground block mb-2">
          {t.referenceImage}
        </label>
        <div className="space-y-4">
          <div className="flex gap-4">
            <Button
              variant="outline"
              onClick={() => referenceInputRef.current?.click()}
              disabled={isGenerating}
            >
              <Upload className="w-4 h-4 mr-2" />
              {referenceImage ? referenceImage.name : t.selectImages}
            </Button>
            <input
              ref={referenceInputRef}
              type="file"
              accept="image/*"
              onChange={handleReferenceSelect}
              className="hidden"
            />
          </div>
          {referencePreview && (
            <div className="mt-4">
              <img
                src={referencePreview}
                alt="Reference preview"
                className="max-w-xs rounded-lg border"
              />
            </div>
          )}
        </div>
      </Card>

      {/* Prompt Inputs */}
      <Card className="p-6">
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <label className="text-sm font-semibold text-foreground">
              {language === "ja" ? "プロンプト入力" : "Prompts"}
            </label>
            <span className="text-xs text-muted-foreground">
              {prompts.length} / {MAX_CUTS}
            </span>
          </div>

          {prompts.map((prompt, index) => (
            <div key={index} className="space-y-2">
              <div className="flex items-start gap-2">
                <div className="flex-1">
                  <label className="text-xs text-muted-foreground block mb-1">
                    {language === "ja" ? `プロンプト ${index + 1}` : `Prompt ${index + 1}`}
                  </label>
                  <textarea
                    value={prompt}
                    onChange={(e) => handlePromptChange(index, e.target.value)}
                    placeholder={language === "ja" ? "画像生成のプロンプトを入力..." : "Enter prompt for image generation..."}
                    className="w-full px-3 py-2 border rounded-md bg-background text-foreground resize-y min-h-[80px]"
                    disabled={isGenerating}
                  />
                </div>
                {prompts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemovePrompt(index)}
                    disabled={isGenerating}
                    className="mt-6 p-2 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950 rounded transition-colors"
                    aria-label={t.delete}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {prompts.length < MAX_CUTS && (
            <Button
              onClick={handleAddPrompt}
              variant="outline"
              disabled={isGenerating}
              className="w-full"
            >
              <Plus className="w-4 h-4 mr-2" />
              {language === "ja" ? `プロンプトを追加 (最大${MAX_CUTS}つまで)` : `Add Prompt (Max ${MAX_CUTS})`}
            </Button>
          )}
        </div>
      </Card>

      {/* Error Message */}
      {error && (
        <Card className="p-4 bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800">
          <p className="text-sm text-red-900 dark:text-red-100">{error}</p>
        </Card>
      )}

      {/* Generate Button */}
      <Card className="p-6">
        <Button
          onClick={handleGenerate}
          disabled={isGenerating || !apiKey.trim() || !referenceImage || getValidPrompts().length === 0}
          className="w-full"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t.generating} ({Math.round(progress)}%)
            </>
          ) : (
            t.generateCuts
          )}
        </Button>
        {isGenerating && (
          <div className="mt-4 w-full bg-muted rounded-full h-2">
            <div
              className="bg-primary h-2 rounded-full transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </Card>

      {/* Generated Images Preview */}
      {generatedImages.length > 0 && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-foreground mb-4">
            {language === "ja" ? "生成された画像" : "Generated Images"}
          </h3>
          <div className="grid grid-cols-3 gap-4 mb-4">
            {generatedImages.map((imgUrl, index) => (
              <img
                key={index}
                src={imgUrl.startsWith("data:") ? imgUrl : `data:image/png;base64,${imgUrl}`}
                alt={`Cut ${index + 1}`}
                className="w-full rounded-lg border"
              />
            ))}
          </div>
        </Card>
      )}

      {/* Layout Settings */}
      {generatedImages.length > 0 && (
        <Card className="p-6">
          <div className="space-y-4">
            <div>
              <label className="text-sm font-semibold text-foreground block mb-2">
                {t.orientation}
              </label>
              <SegmentedControl
                value={orientation}
                onValueChange={(value) => setOrientation(value as Orientation)}
                options={[
                  { value: "portrait", label: t.portrait },
                  { value: "landscape", label: t.landscape },
                ]}
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground block mb-2">
                {t.layout}
              </label>
              <SegmentedControl
                value={layoutType}
                onValueChange={(value) => setLayoutType(value as GridLayoutType)}
                options={[
                  { value: "1x2", label: t.layout1x2 },
                  { value: "2x2", label: t.layout2x2 },
                  { value: "3x3", label: t.layout3x3 },
                ]}
              />
            </div>
          </div>
        </Card>
      )}

      {/* Merged Preview */}
      {mergedCanvas && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold text-foreground mb-4">{t.preview}</h3>
          <div className="flex justify-center mb-4">
            <img
              src={mergedCanvas.toDataURL("image/png")}
              alt="Merged Preview"
              className="max-w-full h-auto rounded-lg border"
            />
          </div>
          <div className="flex justify-center">
            <Button onClick={handleDownload} className="gap-2">
              <Download className="w-4 h-4" />
              {t.download}
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

