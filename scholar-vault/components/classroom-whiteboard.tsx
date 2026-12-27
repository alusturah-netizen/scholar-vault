'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { RotateCcw } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

const Excalidraw = dynamic(() => import('@excalidraw/excalidraw').then((module) => module.Excalidraw), {
  ssr: false,
  loading: () => <div className="board-loading" role="status">Loading whiteboard…</div>,
})

export type BoardScene = {
  class_id: string
  updated_by: string
  elements: ExcalidrawElement[]
  files: BinaryFiles
  updated_at: string
}

type SceneState = { elements: ExcalidrawElement[]; files: BinaryFiles }
type Props = { classId: string; profileId: string; isOwner: boolean; initialScene: BoardScene | null }

const emptyScene: SceneState = { elements: [], files: {} }
const signatureFor = (scene: SceneState) => JSON.stringify([scene.elements, scene.files])

function creatorOf(element: ExcalidrawElement, creators: Map<string, string>) {
  const stored = element.customData?.createdBy
  return typeof stored === 'string' ? stored : creators.get(element.id)
}

function attributeScene(scene: SceneState, creators: Map<string, string>, authorId: string): SceneState {
  const elements = scene.elements.map((element) => {
    const stored = element.customData?.createdBy
    const creator = typeof stored === 'string' ? stored : creators.get(element.id) ?? authorId
    if (!creators.has(element.id)) creators.set(element.id, creator)
    // Excalidraw rebuilds elements on later edits, dropping customData, so it must be re-stamped
    // on every scene change or the creator is lost when the scene is saved.
    if (stored === creator) return element
    return { ...element, customData: { ...element.customData, createdBy: creator } }
  })
  return { elements, files: scene.files }
}

export default function ClassroomWhiteboard({ classId, profileId, isOwner, initialScene }: Props) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const initialRef = useRef<SceneState>({ elements: initialScene?.elements ?? emptyScene.elements, files: initialScene?.files ?? emptyScene.files })
  const creators = useRef<Map<string, string>>(new Map())
  const lastSavedSignature = useRef('')
  if (!lastSavedSignature.current) {
    lastSavedSignature.current = signatureFor(attributeScene(initialRef.current, creators.current, initialScene?.updated_by ?? profileId))
  }
  const pendingScene = useRef<SceneState | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSaving = useRef(false)
  const pointerDown = useRef(false)
  const pendingRemote = useRef<{ scene: SceneState; authorId: string } | null>(null)
  const [saveState, setSaveState] = useState('All changes saved')

  function applyRemoteScene(raw: SceneState, isReset = false, authorId = profileId) {
    const remote = isReset ? { ...emptyScene } : attributeScene(raw, creators.current, authorId)
    lastSavedSignature.current = signatureFor(remote)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (isReset) {
      pendingScene.current = null
      apiRef.current?.resetScene()
      setSaveState('All changes saved')
      return
    }
    apiRef.current?.addFiles(Object.values(remote.files))
    apiRef.current?.updateScene({ elements: remote.elements })
    setSaveState('All changes saved')
  }

  useEffect(() => {
    const supabase = createClient()
    const channel = supabase.channel(`class-board-scene-${classId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'class_board_scenes', filter: `class_id=eq.${classId}` }, (payload) => {
        if (payload.eventType === 'DELETE') {
          if (pointerDown.current) pendingRemote.current = { scene: { ...emptyScene }, authorId: profileId }
          else applyRemoteScene(emptyScene, true)
          return
        }
        const row = payload.new as BoardScene
        const remote = { elements: row.elements ?? [], files: row.files ?? {} }
        if (row.updated_by === profileId) {
          lastSavedSignature.current = signatureFor(attributeScene(remote, creators.current, row.updated_by))
          return
        }
        if (pointerDown.current) {
          pendingRemote.current = { scene: remote, authorId: row.updated_by }
          return
        }
        applyRemoteScene(remote, false, row.updated_by)
      })
      .subscribe()

    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
      pointerDown.current = false
      void flushPendingScene()
    }
  }, [classId, profileId])

  async function flushPendingScene() {
    if (isSaving.current || !pendingScene.current) return
    if (pointerDown.current) {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => void flushPendingScene(), 700)
      return
    }
    isSaving.current = true
    const scene = pendingScene.current
    pendingScene.current = null
    let failed = false
    try {
      const { error } = await createClient().from('class_board_scenes').upsert({
        class_id: classId,
        updated_by: profileId,
        elements: scene.elements,
        files: scene.files,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'class_id' })
      if (error) throw error
      lastSavedSignature.current = signatureFor(scene)
      setSaveState('All changes saved')
    } catch {
      failed = true
      pendingScene.current = scene
      setSaveState('Could not save. Retrying…')
      saveTimer.current = setTimeout(() => void flushPendingScene(), 1800)
    } finally {
      isSaving.current = false
      if (pendingScene.current && !failed) {
        saveTimer.current = setTimeout(() => void flushPendingScene(), 300)
      }
    }
  }

  function handleSceneChange(elements: readonly ExcalidrawElement[], _appState: AppState, files: BinaryFiles) {
    const nextScene = attributeScene({ elements: [...elements], files }, creators.current, profileId)
    const signature = signatureFor(nextScene)
    if (signature === lastSavedSignature.current) return
    pendingScene.current = nextScene
    setSaveState('Saving…')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => void flushPendingScene(), 700)
  }

  function handlePointerDown() {
    pointerDown.current = true
  }

  function handlePointerUp() {
    if (!pointerDown.current) return
    pointerDown.current = false
    const remote = pendingRemote.current
    if (remote) {
      pendingRemote.current = null
      const { scene, authorId } = remote
      applyRemoteScene(scene, scene.elements.length === 0 && Object.keys(scene.files).length === 0, authorId)
    }
    if (pendingScene.current && !saveTimer.current) {
      saveTimer.current = setTimeout(() => void flushPendingScene(), 300)
    }
  }

  function clearMyMarks() {
    const current = apiRef.current?.getSceneElements() ?? []
    const elements = current.filter((element) => creatorOf(element, creators.current) !== profileId)
    apiRef.current?.updateScene({ elements, appState: { selectedElementIds: {} } })
  }

  async function clearBoard() {
    pendingScene.current = null
    pendingRemote.current = null
    if (saveTimer.current) clearTimeout(saveTimer.current)
    setSaveState('Clearing…')
    const { error } = await createClient().from('class_board_scenes').upsert({
      class_id: classId,
      updated_by: profileId,
      elements: [],
      files: {},
      updated_at: new Date().toISOString(),
    }, { onConflict: 'class_id' })
    if (error) {
      setSaveState('Could not clear the board')
      return
    }
    lastSavedSignature.current = signatureFor(emptyScene)
    apiRef.current?.resetScene()
    setSaveState('All changes saved')
  }

  return (
    <section className="classroom-board-panel" aria-label="Shared whiteboard">
      <div className="board-toolbar">
        <span className="board-live"><i /> {saveState}</span>
        <button className="button button-light board-clear" disabled={saveState === 'Saving…' || saveState === 'Clearing…'} onClick={isOwner ? () => void clearBoard() : clearMyMarks}>
          <RotateCcw size={14} /> {isOwner ? 'Clear board' : 'Clear my marks'}
        </button>
      </div>
      <div
        className="board-canvas-wrap board-excalidraw-wrap"
        onPointerDownCapture={handlePointerDown}
        onPointerUpCapture={handlePointerUp}
        onPointerCancelCapture={handlePointerUp}
      >
        <Excalidraw
          excalidrawAPI={(api) => { apiRef.current = api }}
          initialData={{
            elements: initialRef.current.elements,
            appState: { viewBackgroundColor: '#ffffff' },
            files: initialRef.current.files,
          }}
          onChange={handleSceneChange}
          isCollaborating
          theme="light"
          UIOptions={{ canvasActions: { saveToActiveFile: false, loadScene: false, export: { saveFileToDisk: false } } }}
        />
      </div>
      <p className="board-hint">Changes sync live with everyone in this class.</p>
    </section>
  )
}
