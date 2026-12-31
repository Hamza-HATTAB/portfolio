"use client"

import { Select } from "@/components/workbench/form-controls"
import { useState } from "react"
import { apiRequest, jsonRequest } from "@/lib/api"
import { CreateDrawer } from "../workbench/create-drawer"
import { EntityFields } from "../workbench/entity-fields"
import type { Supplier } from "./types"

export function SupplierEditor({ path, saved }: { path: string; saved: () => void }) {
  return <CreateDrawer title="Ajouter un fournisseur" save={async form => {
    await apiRequest(`${path}/suppliers`, jsonRequest("POST", Object.fromEntries(form)))
    saved()
  }}><EntityFields /></CreateDrawer>
}

export function SupplierProductEditor({ path, suppliers, saved }: { path: string; suppliers: Supplier[]; saved: (id: string) => void }) {
  return <CreateDrawer title="Ajouter un produit fournisseur" save={async form => {
    const id = String(form.get("supplier"))
    form.delete("supplier")
    await apiRequest(`${path}/suppliers/${encodeURIComponent(id)}/products`, jsonRequest("POST", Object.fromEntries(form)))
    saved(id)
  }}>
    <SupplierSelect suppliers={suppliers} />
    <EntityFields codeLabel="Référence fournisseur" codeName="supplierRef" codeLength={120} />
  </CreateDrawer>
}

export function SupplierSelect({ suppliers, value, onChange }: { suppliers: Supplier[]; value?: string; onChange?: (id: string) => void }) {
  const [selected, setSelected] = useState("")
  return <label>Fournisseur <Select required name="supplier" value={value ?? selected} onChange={event => {
    setSelected(event.target.value)
    onChange?.(event.target.value)
  }}>
    <option value="">Choisir</option>
    {suppliers.filter(item => !item.archivedAt).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </Select></label>
}
