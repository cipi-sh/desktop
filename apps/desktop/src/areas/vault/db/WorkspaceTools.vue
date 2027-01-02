<script setup lang="ts">
import { ArrowRightLeft, Database, Download, Ellipsis, Pencil, Unplug, Upload } from "lucide-vue-next";
import { computed } from "vue";

import Button from "@/components/ui/Button.vue";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { openDialog } from "./dialogs";
import JobsMenu from "./JobsMenu.vue";
import { openQuery, type Workspace } from "./workspace";

/** What one does with a whole database: in the header of its page, or in the
 *  line above the tables where it is a part of another page. */
const props = defineProps<{ ws: Workspace; editable: boolean; within: boolean }>();
defineEmits<{ edit: []; leave: []; databases: [] }>();

const engine = computed(() => props.ws.opened?.engine);
const redis = computed(() => engine.value === "redis");
const mayChange = computed(() => !!props.ws.opened && !props.ws.opened.read_only);
</script>

<template>
  <JobsMenu />
  <DropdownMenu v-if="ws.opened">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="sm" :class="within ? 'h-7 w-7 px-0' : 'w-8 px-0'" aria-label="More" title="More"><Ellipsis /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="min-w-[220px]">
      <template v-if="!redis && (ws.database || engine === 'sqlite')">
        <DropdownMenuItem @select="openDialog = { type: 'export_database', database: ws.database, tables: [] }"><Download class="size-3.5" /> Export the database</DropdownMenuItem>
        <DropdownMenuItem v-if="mayChange" @select="openDialog = { type: 'import', database: ws.database, table: null }"><Upload class="size-3.5" /> Import a file</DropdownMenuItem>
        <DropdownMenuItem v-if="engine !== 'sqlite'" @select="openDialog = { type: 'copy', database: ws.database, tables: [] }"><ArrowRightLeft class="size-3.5" /> Copy to another database</DropdownMenuItem>
        <DropdownMenuSeparator />
      </template>
      <DropdownMenuItem v-if="within" @select="$emit('databases')"><Database class="size-3.5" /> Open in Databases</DropdownMenuItem>
      <DropdownMenuItem v-if="editable" @select="$emit('edit')"><Pencil class="size-3.5" /> Edit the connection</DropdownMenuItem>
      <DropdownMenuItem @select="$emit('leave')"><Unplug class="size-3.5" /> Disconnect</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  <Button v-if="ws.state === 'open' && !redis" variant="outline" size="sm" :class="within && 'h-7'" @click="openQuery(ws)">New query</Button>
</template>
