<script setup lang="ts">
import { computed, type Component } from 'vue'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignJustify,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BringToFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  CopyCheck,
  Download,
  Expand,
  Eye,
  File,
  FileArchive,
  FileDown,
  FileText,
  FolderOpen,
  Grid3x3,
  Grip,
  Image,
  ImagePlus,
  Images,
  LayoutGrid,
  LayoutTemplate,
  LoaderCircle,
  Minus,
  Palette,
  Plus,
  Printer,
  RectangleVertical,
  RefreshCw,
  RotateCcw,
  Save,
  Scan,
  Scissors,
  SendToBack,
  Shapes,
  Share,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  SquarePlus,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Trash2,
  TriangleAlert,
  Type,
  Undo2,
  Upload,
  UserX,
  X,
} from '@lucide/vue'

const props = defineProps<{
  name: string
}>()

const ICONS: Record<string, Component> = {
  'i-lucide-align-horizontal-justify-center': AlignHorizontalJustifyCenter,
  'i-lucide-align-horizontal-justify-end': AlignHorizontalJustifyEnd,
  'i-lucide-align-horizontal-justify-start': AlignHorizontalJustifyStart,
  'i-lucide-align-justify': AlignJustify,
  'i-lucide-align-vertical-justify-center': AlignVerticalJustifyCenter,
  'i-lucide-align-vertical-justify-end': AlignVerticalJustifyEnd,
  'i-lucide-align-vertical-justify-start': AlignVerticalJustifyStart,
  'i-lucide-arrow-down': ArrowDown,
  'i-lucide-arrow-left': ArrowLeft,
  'i-lucide-arrow-right': ArrowRight,
  'i-lucide-book-open': BookOpen,
  'i-lucide-bring-to-front': BringToFront,
  'i-lucide-check': Check,
  'i-lucide-chevron-down': ChevronDown,
  'i-lucide-chevron-left': ChevronLeft,
  'i-lucide-chevron-right': ChevronRight,
  'i-lucide-circle': Circle,
  'i-lucide-circle-check': CircleCheck,
  'i-lucide-circle-dashed': CircleDashed,
  'i-lucide-copy-check': CopyCheck,
  'i-lucide-download': Download,
  'i-lucide-expand': Expand,
  'i-lucide-eye': Eye,
  'i-lucide-file': File,
  'i-lucide-file-archive': FileArchive,
  'i-lucide-file-down': FileDown,
  'i-lucide-file-text': FileText,
  'i-lucide-folder-open': FolderOpen,
  'i-lucide-grid-3x3': Grid3x3,
  'i-lucide-grip': Grip,
  'i-lucide-image': Image,
  'i-lucide-image-plus': ImagePlus,
  'i-lucide-images': Images,
  'i-lucide-layout-grid': LayoutGrid,
  'i-lucide-layout-template': LayoutTemplate,
  'i-lucide-loader-circle': LoaderCircle,
  'i-lucide-minus': Minus,
  'i-lucide-palette': Palette,
  'i-lucide-plus': Plus,
  'i-lucide-printer': Printer,
  'i-lucide-rectangle-vertical': RectangleVertical,
  'i-lucide-refresh-cw': RefreshCw,
  'i-lucide-rotate-ccw': RotateCcw,
  'i-lucide-save': Save,
  'i-lucide-scan': Scan,
  'i-lucide-scissors': Scissors,
  'i-lucide-send-to-back': SendToBack,
  'i-lucide-shapes': Shapes,
  'i-lucide-share': Share,
  'i-lucide-sliders-horizontal': SlidersHorizontal,
  'i-lucide-smartphone': Smartphone,
  'i-lucide-sparkles': Sparkles,
  'i-lucide-square': Square,
  'i-lucide-square-plus': SquarePlus,
  'i-lucide-text-align-center': TextAlignCenter,
  'i-lucide-text-align-end': TextAlignEnd,
  'i-lucide-text-align-start': TextAlignStart,
  'i-lucide-trash-2': Trash2,
  'i-lucide-triangle-alert': TriangleAlert,
  'i-lucide-type': Type,
  'i-lucide-undo-2': Undo2,
  'i-lucide-upload': Upload,
  'i-lucide-user-x': UserX,
  'i-lucide-x': X,
}

const iconComponent = computed(() => ICONS[props.name] ?? null)
const isGithub = computed(() => props.name === 'i-lucide-github')
</script>

<template>
  <svg
    v-if="isGithub"
    class="iconify"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path
      d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"
    />
    <path d="M9 18c-4.51 2-5-2-7-2" />
  </svg>
  <component :is="iconComponent" v-else-if="iconComponent" class="iconify" :stroke-width="2" />
</template>
