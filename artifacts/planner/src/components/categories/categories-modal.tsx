import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListCategories, useCreateCategory, useUpdateCategory, useDeleteCategory,
  getListCategoriesQueryKey, getListTasksQueryKey, Category,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Trash2, Plus, Check, Pencil, X } from "lucide-react";
import { cn } from "@/lib/utils";

const PALETTE = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e",
  "#10b981", "#14b8a6", "#06b6d4", "#0ea5e9", "#3b82f6", "#6366f1",
  "#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#f43f5e", "#64748b",
];

interface Props { isOpen: boolean; onClose: () => void; }

export default function CategoriesModal({ isOpen, onClose }: Props) {
  const { data: categories } = useListCategories({ query: { enabled: isOpen, queryKey: getListCategoriesQueryKey() } });
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(PALETTE[10]);
  const [newLongTerm, setNewLongTerm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("");
  const [editLongTerm, setEditLongTerm] = useState(false);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
    qc.invalidateQueries({ queryKey: getListTasksQueryKey() });
  };

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) { toast({ title: "Введите название", variant: "destructive" }); return; }
    create.mutate({ data: { name, color: newColor, longTerm: newLongTerm } }, {
      onSuccess: () => { invalidate(); setNewName(""); setNewLongTerm(false); toast({ title: "Категория создана" }); },
      onError: () => toast({ title: "Ошибка", variant: "destructive" }),
    });
  };

  const startEdit = (c: Category) => { setEditingId(c.id); setEditName(c.name); setEditColor(c.color); setEditLongTerm(c.longTerm ?? false); };
  const cancelEdit = () => { setEditingId(null); setEditName(""); setEditColor(""); setEditLongTerm(false); };
  const saveEdit = () => {
    if (editingId === null) return;
    const name = editName.trim();
    if (!name) { toast({ title: "Название не может быть пустым", variant: "destructive" }); return; }
    update.mutate({ id: editingId, data: { name, color: editColor, longTerm: editLongTerm } }, {
      onSuccess: () => { invalidate(); cancelEdit(); toast({ title: "Сохранено" }); },
      onError: () => toast({ title: "Ошибка", variant: "destructive" }),
    });
  };

  const handleDelete = (id: number, name: string) => {
    if (!confirm(`Удалить категорию «${name}»? Задачи с этой категорией останутся без неё.`)) return;
    remove.mutate({ id }, {
      onSuccess: () => { invalidate(); toast({ title: "Удалено" }); },
      onError: () => toast({ title: "Ошибка", variant: "destructive" }),
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader><DialogTitle>Категории</DialogTitle></DialogHeader>

        {/* Create */}
        <div className="border rounded-lg p-3 bg-muted/30">
          <div className="text-sm font-medium mb-2">Новая категория</div>
          <div className="flex gap-2 mb-2">
            <Input placeholder="Например: Работа, Личное, Учёба…" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleCreate()} />
            <Button onClick={handleCreate} disabled={create.isPending}><Plus className="w-4 h-4 mr-1" />Создать</Button>
          </div>
          <ColorPalette value={newColor} onChange={setNewColor} />
          <label className="flex items-center gap-2 mt-2 text-sm cursor-pointer">
            <Checkbox checked={newLongTerm} onCheckedChange={(v) => setNewLongTerm(v === true)} />
            Долгосрочная категория
          </label>
        </div>

        {/* List */}
        <div className="max-h-[340px] overflow-y-auto -mx-1 px-1 space-y-1.5">
          {(!categories || categories.length === 0) && (
            <p className="text-sm text-muted-foreground text-center py-6">Нет категорий. Создайте первую выше.</p>
          )}
          {categories?.map((c) => (
            <div key={c.id} className="border rounded-lg p-2.5 flex items-center gap-2">
              {editingId === c.id ? (
                <div className="flex-1 space-y-2">
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8" />
                  <ColorPalette value={editColor} onChange={setEditColor} />
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={editLongTerm} onCheckedChange={(v) => setEditLongTerm(v === true)} />
                    Долгосрочная категория
                  </label>
                  <div className="flex gap-1.5">
                    <Button size="sm" onClick={saveEdit} disabled={update.isPending}><Check className="w-3.5 h-3.5 mr-1" />Сохранить</Button>
                    <Button size="sm" variant="ghost" onClick={cancelEdit}><X className="w-3.5 h-3.5 mr-1" />Отмена</Button>
                  </div>
                </div>
              ) : (
                <>
                  <span className="w-5 h-5 rounded-full border shadow-sm shrink-0" style={{ backgroundColor: c.color }} />
                  <span className="flex-1 font-medium text-sm flex items-center gap-2">
                    {c.name}
                    {c.longTerm && <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-primary/10 text-primary">Долгосрочная</span>}
                  </span>
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(c)}><Pencil className="w-3.5 h-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-red-600 hover:text-red-700" onClick={() => handleDelete(c.id, c.name)}><Trash2 className="w-3.5 h-3.5" /></Button>
                </>
              )}
            </div>
          ))}
        </div>

        <DialogFooter><Button variant="outline" onClick={onClose}>Закрыть</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ColorPalette({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PALETTE.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)}
          className={cn("w-6 h-6 rounded-full border-2 transition-all", value === c ? "border-foreground scale-110 shadow" : "border-transparent hover:scale-105")}
          style={{ backgroundColor: c }} aria-label={c} />
      ))}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)}
        className="w-6 h-6 rounded-full border cursor-pointer" title="Свой цвет" />
    </div>
  );
}
