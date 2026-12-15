import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, Pencil, Plus, Save, Trash2, RefreshCcw, ConciergeBell, UtensilsCrossed, Building2 } from "lucide-react";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import {
  createDefaultMenuCategory,
  createDefaultMenuItem,
  deleteDefaultMenuCategory,
  deleteDefaultMenuItem,
  fetchDefaultMenuCatalogue,
  initializeDefaultMenuForHotel,
  updateDefaultMenuCategory,
  updateDefaultMenuItem,
  type DefaultMenuCategory,
  type DefaultMenuItem,
} from "../../services/adminApi";
import { formatKsh } from "../../components/admin/adminFormat";
import "../../styles/admin.css";

const emptyCategoryForm = () => ({ slug: "", label: "", sortOrder: 0, isActive: true });
const emptyItemForm = (category = "breakfast") => ({ category, name: "", description: "", price: "", imageUrl: "", sortOrder: 0, isActive: true });

export default function AdminDefaultMenuScreen() {
  const { authFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [categories, setCategories] = useState<DefaultMenuCategory[]>([]);
  const [items, setItems] = useState<DefaultMenuItem[]>([]);
  const [categoryForm, setCategoryForm] = useState(emptyCategoryForm());
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);

  const [itemForm, setItemForm] = useState(emptyItemForm());
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const [hotelIdInput, setHotelIdInput] = useState("");
  const [hotelInitMessage, setHotelInitMessage] = useState<string | null>(null);
  const [hotelInitBusy, setHotelInitBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDefaultMenuCatalogue(authFetch);
      setCategories(data.categories || []);
      setItems(data.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the default menu catalogue.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // View state only: which category the item list shows, and whether the add form is open.
  const [filterCategory, setFilterCategory] = useState("");
  const [showItemForm, setShowItemForm] = useState(false);
  const categoryFormRef = useRef<HTMLDivElement | null>(null);
  const itemFormRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (editingCategoryId) categoryFormRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [editingCategoryId]);
  useEffect(() => {
    if (editingItemId) itemFormRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [editingItemId]);

  const categoryOptions = useMemo(() => categories.filter((c) => c.is_active), [categories]);

  const clearMessages = () => {
    setError(null);
    setSuccess(null);
  };

  const submitCategory = async () => {
    clearMessages();
    const slug = categoryForm.slug.trim();
    const label = categoryForm.label.trim();
    if (!slug || !label) {
      setError("Category slug and label are required.");
      return;
    }
    setSaving(true);
    try {
      if (editingCategoryId) {
        await updateDefaultMenuCategory(authFetch, editingCategoryId, {
          slug,
          label,
          sortOrder: Number(categoryForm.sortOrder) || 0,
          isActive: categoryForm.isActive,
        });
        setSuccess("Default menu category updated.");
      } else {
        await createDefaultMenuCategory(authFetch, {
          slug,
          label,
          sortOrder: Number(categoryForm.sortOrder) || 0,
          isActive: categoryForm.isActive,
        });
        setSuccess("Default menu category created.");
      }
      setCategoryForm(emptyCategoryForm());
      setEditingCategoryId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the category.");
    } finally {
      setSaving(false);
    }
  };

  const toggleCategoryArchive = async (category: DefaultMenuCategory) => {
    clearMessages();
    try {
      await updateDefaultMenuCategory(authFetch, category.id, { isActive: !category.is_active });
      await load();
      setSuccess(`Category ${category.label} ${category.is_active ? "archived" : "restored"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this category.");
    }
  };

  const deleteCategory = async (categoryId: string) => {
    clearMessages();
    if (!window.confirm("Delete this default category? Items already assigned to it must be moved first.")) return;
    try {
      await deleteDefaultMenuCategory(authFetch, categoryId);
      await load();
      setSuccess("Default category deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this category.");
    }
  };

  const startCategoryEdit = (category: DefaultMenuCategory) => {
    clearMessages();
    setEditingCategoryId(category.id);
    setCategoryForm({
      slug: category.slug,
      label: category.label,
      sortOrder: category.sort_order,
      isActive: category.is_active,
    });
  };

  const submitItem = async () => {
    clearMessages();
    const price = Number(itemForm.price);
    if (!itemForm.name.trim()) {
      setError("Item name is required.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError("Default item price must be a positive number.");
      return;
    }
    if (!categoryOptions.some((cat) => cat.slug === itemForm.category)) {
      setError("Choose a valid default category.");
      return;
    }
    setSaving(true);
    try {
      if (editingItemId) {
        await updateDefaultMenuItem(authFetch, editingItemId, {
          category: itemForm.category,
          name: itemForm.name.trim(),
          description: itemForm.description.trim() || undefined,
          price,
          imageUrl: itemForm.imageUrl.trim() || undefined,
          sortOrder: Number(itemForm.sortOrder) || 0,
          isActive: itemForm.isActive,
        });
        setSuccess("Default menu item updated.");
      } else {
        await createDefaultMenuItem(authFetch, {
          category: itemForm.category,
          name: itemForm.name.trim(),
          description: itemForm.description.trim() || undefined,
          price,
          imageUrl: itemForm.imageUrl.trim() || undefined,
          sortOrder: Number(itemForm.sortOrder) || 0,
          isActive: itemForm.isActive,
        });
        setSuccess("Default menu item created.");
      }
      setItemForm(emptyItemForm(itemForm.category));
      setEditingItemId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the menu item.");
    } finally {
      setSaving(false);
    }
  };

  const toggleItemArchive = async (item: DefaultMenuItem) => {
    clearMessages();
    try {
      await updateDefaultMenuItem(authFetch, item.id, { isActive: !item.is_active });
      await load();
      setSuccess(`Menu item ${item.name} ${item.is_active ? "archived" : "restored"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this menu item.");
    }
  };

  const deleteItem = async (itemId: string) => {
    clearMessages();
    if (!window.confirm("Delete this central menu item? Existing hotel copies are not deleted.")) return;
    try {
      await deleteDefaultMenuItem(authFetch, itemId);
      await load();
      setSuccess("Default menu item deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete this menu item.");
    }
  };

  const startItemEdit = (item: DefaultMenuItem) => {
    clearMessages();
    setEditingItemId(item.id);
    setItemForm({
      category: item.category,
      name: item.name,
      description: item.description || "",
      price: String(item.price),
      imageUrl: item.image_url || "",
      sortOrder: item.sort_order,
      isActive: item.is_active,
    });
  };

  const handleHotelInit = async () => {
    const hotelId = hotelIdInput.trim();
    if (!hotelId) {
      setHotelInitMessage("Enter a hotel ID to initialize an empty menu.");
      return;
    }
    setHotelInitBusy(true);
    setHotelInitMessage(null);
    try {
      const result = await initializeDefaultMenuForHotel(authFetch, hotelId);
      const statusText = result.initialized
        ? `Initialized ${result.cloned} default menu item${result.cloned === 1 ? "" : "s"}.`
        : result.reason === "already_populated"
          ? "Skipped: this hotel already has menu items."
          : result.reason === "no_default_items"
            ? "Skipped: there are no active default menu items to clone."
            : "Skipped: no action needed.";
      setHotelInitMessage(statusText);
    } catch (err) {
      setHotelInitMessage(err instanceof Error ? err.message : "Could not initialize this hotel's menu.");
    } finally {
      setHotelInitBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="ah ah-center">
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  const labelFor = (slug: string) => categories.find((c) => c.slug === slug)?.label ?? slug;
  const filterSlug = categories.some((c) => c.slug === filterCategory) ? filterCategory : "";
  const shownItems = filterSlug ? items.filter((i) => i.category === filterSlug) : items;
  const itemFormOpen = showItemForm || !!editingItemId;

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Default menu</h1>
          <p>Manage the categories and items new hotels start with, and control availability.</p>
        </div>
      </header>

      {error && <p className="ah-toast" data-tone="bad" role="alert">{error}</p>}
      {success && <p className="ah-toast" role="status">{success}</p>}

      <div className="ah-split">
        <section className="ah-panel">
          <div className="ah-panel-head">
            <div>
              <h2>Menu categories</h2>
              <p>Default categories for hotel menus.</p>
            </div>
          </div>

          <div className="ah-cream" ref={categoryFormRef}>
            <div className="ah-form">
              <label className="ah-field">
                Label
                <input value={categoryForm.label} onChange={(e) => setCategoryForm((prev) => ({ ...prev, label: e.target.value }))} placeholder="e.g. Breakfast" />
              </label>
              <label className="ah-field">
                Slug
                <input value={categoryForm.slug} onChange={(e) => setCategoryForm((prev) => ({ ...prev, slug: e.target.value }))} placeholder="e.g. breakfast" />
              </label>
              <label className="ah-field">
                Sort order
                <input type="number" min={0} value={categoryForm.sortOrder} onChange={(e) => setCategoryForm((prev) => ({ ...prev, sortOrder: Number(e.target.value) || 0 }))} />
              </label>
              <label className="ah-check">
                <input type="checkbox" checked={categoryForm.isActive} onChange={(e) => setCategoryForm((prev) => ({ ...prev, isActive: e.target.checked }))} />
                Active
              </label>
              <div className="ah-actions-row ah-field-wide">
                <button type="button" className="ah-btn ah-btn-primary" onClick={submitCategory} disabled={saving}>
                  {editingCategoryId ? <Save size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
                  {saving ? "Saving…" : editingCategoryId ? "Update category" : "Create category"}
                </button>
                {editingCategoryId && (
                  <button type="button" className="ah-btn" onClick={() => { setEditingCategoryId(null); setCategoryForm(emptyCategoryForm()); }}>
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="ah-empty">No default categories yet.</div>
          ) : (
            <ul className="ah-list">
              {categories.map((category) => (
                <li key={category.id} className={`ah-row${filterSlug === category.slug ? " is-selected" : ""}`}>
                  <span className="ah-tile" aria-hidden="true"><ConciergeBell size={22} /></span>
                  <button
                    type="button"
                    className="ah-grow"
                    aria-pressed={filterSlug === category.slug}
                    title="Show this category's items"
                    onClick={() => setFilterCategory(filterSlug === category.slug ? "" : category.slug)}
                  >
                    <strong>{category.label}</strong>
                    <small>{category.slug} · sort {category.sort_order}</small>
                    <span className="ah-pill" data-tone={category.is_active ? "good" : undefined}>{category.is_active ? "Active" : "Archived"}</span>
                  </button>
                  <button type="button" className="ah-iconbtn" onClick={() => startCategoryEdit(category)} aria-label="Edit category" title="Edit">
                    <Pencil size={16} />
                  </button>
                  <button type="button" className="ah-iconbtn" onClick={() => toggleCategoryArchive(category)} aria-label={category.is_active ? "Archive category" : "Restore category"} title={category.is_active ? "Archive" : "Restore"}>
                    <Archive size={16} />
                  </button>
                  <button type="button" className="ah-iconbtn ah-red" onClick={() => deleteCategory(category.id)} aria-label="Delete category" title="Delete">
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ah-panel">
          <div className="ah-panel-head">
            <div>
              <h2>Menu items</h2>
              <p>{filterSlug ? `Showing ${labelFor(filterSlug)}.` : "Showing every category."}</p>
            </div>
            <div className="ah-actions-row">
              <select className="ah-input" style={{ width: "auto" }} aria-label="Show category" value={filterSlug} onChange={(e) => setFilterCategory(e.target.value)}>
                <option value="">All categories</option>
                {categories.map((c) => <option key={c.id} value={c.slug}>{c.label}</option>)}
              </select>
              {!itemFormOpen && (
                <button type="button" className="ah-btn ah-btn-primary" onClick={() => setShowItemForm(true)}>
                  <Plus size={15} aria-hidden="true" /> Add item
                </button>
              )}
            </div>
          </div>

          {itemFormOpen && (
            <div className="ah-cream" ref={itemFormRef}>
              <div className="ah-form">
                <label className="ah-field">
                  Category
                  <select value={itemForm.category} onChange={(e) => setItemForm((prev) => ({ ...prev, category: e.target.value }))}>
                    {categoryOptions.length === 0 ? <option value="">No active categories</option> : categoryOptions.map((cat) => <option key={cat.id} value={cat.slug}>{cat.label}</option>)}
                  </select>
                </label>
                <label className="ah-field">
                  Item name
                  <input value={itemForm.name} onChange={(e) => setItemForm((prev) => ({ ...prev, name: e.target.value }))} placeholder="e.g. Chicken + Ugali" />
                </label>
                <label className="ah-field">
                  Price (KSh)
                  <input type="number" min="0" step="0.01" value={itemForm.price} onChange={(e) => setItemForm((prev) => ({ ...prev, price: e.target.value }))} />
                </label>
                <label className="ah-field">
                  Sort order
                  <input type="number" min={0} value={itemForm.sortOrder} onChange={(e) => setItemForm((prev) => ({ ...prev, sortOrder: Number(e.target.value) || 0 }))} />
                </label>
                <label className="ah-field ah-field-wide">
                  Image URL
                  <input value={itemForm.imageUrl} onChange={(e) => setItemForm((prev) => ({ ...prev, imageUrl: e.target.value }))} placeholder="https://" />
                </label>
                <label className="ah-field ah-field-wide">
                  Description
                  <textarea rows={2} value={itemForm.description} onChange={(e) => setItemForm((prev) => ({ ...prev, description: e.target.value }))} />
                </label>
                <label className="ah-check">
                  <input type="checkbox" checked={itemForm.isActive} onChange={(e) => setItemForm((prev) => ({ ...prev, isActive: e.target.checked }))} />
                  Active
                </label>
                <div className="ah-actions-row ah-field-wide">
                  <button type="button" className="ah-btn ah-btn-primary" onClick={submitItem} disabled={saving}>
                    {editingItemId ? <Save size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
                    {saving ? "Saving…" : editingItemId ? "Update item" : "Create item"}
                  </button>
                  <button
                    type="button"
                    className="ah-btn"
                    onClick={() => {
                      if (editingItemId) { setEditingItemId(null); setItemForm(emptyItemForm(itemForm.category)); }
                      setShowItemForm(false);
                    }}
                  >
                    {editingItemId ? "Cancel" : "Close"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {shownItems.length === 0 ? (
            <div className="ah-empty">{items.length === 0 ? "No default items yet." : "No items in this category yet."}</div>
          ) : (
            <ul className="ah-list">
              {shownItems.map((item) => (
                <li key={item.id} className="ah-row">
                  <span className="ah-thumb" aria-hidden="true">
                    <UtensilsCrossed size={20} />
                    {item.image_url && <img src={item.image_url} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
                  </span>
                  <span className="ah-grow">
                    <strong>{item.name}</strong>
                    <small>{labelFor(item.category)} · {formatKsh(item.price)}</small>
                  </span>
                  <span className="ah-pill" data-tone={item.is_active ? "good" : undefined}>{item.is_active ? "Active" : "Archived"}</span>
                  <button type="button" className="ah-iconbtn" onClick={() => startItemEdit(item)} aria-label="Edit item" title="Edit">
                    <Pencil size={16} />
                  </button>
                  <button type="button" className="ah-iconbtn" onClick={() => toggleItemArchive(item)} aria-label={item.is_active ? "Archive item" : "Restore item"} title={item.is_active ? "Archive" : "Restore"}>
                    <Archive size={16} />
                  </button>
                  <button type="button" className="ah-iconbtn ah-red" onClick={() => deleteItem(item.id)} aria-label="Delete item" title="Delete">
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="ah-cream ah-banner">
        <span className="ah-tile" aria-hidden="true"><Building2 size={22} /></span>
        <div className="ah-grow">
          <strong>Initialize empty hotel menus</strong>
          <span>Copy the default menu into a hotel that has none yet.</span>
          {hotelInitMessage && <b role="status">{hotelInitMessage}</b>}
        </div>
        <input className="ah-input" aria-label="Hotel ID" value={hotelIdInput} onChange={(e) => setHotelIdInput(e.target.value)} placeholder="Hotel ID" />
        <button type="button" className="ah-btn ah-btn-primary" onClick={handleHotelInit} disabled={hotelInitBusy}>
          {hotelInitBusy ? <Spinner size="small" color="#fff" /> : <RefreshCcw size={15} aria-hidden="true" />}
          {hotelInitBusy ? "Initializing…" : "Initialize default menu"}
        </button>
      </section>
    </div>
  );
}
