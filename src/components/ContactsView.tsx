import { useState } from 'react';
import { Pencil, Phone, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import type { ContactItem } from '../types/telephony';

interface ContactsViewProps {
  contacts: ContactItem[];
  onCreate: (input: {
    name: string;
    phoneNumber: string;
    preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL';
    notes?: string;
  }) => Promise<void>;
  onUpdate: (
    contactId: string,
    input: {
      name: string;
      phoneNumber: string;
      preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL';
      notes?: string;
    }
  ) => Promise<void>;
  onDelete: (contactId: string) => Promise<void>;
  onDialContact: (phoneNumber: string, preferredCarrier: 'AUTO' | 'DIALOG' | 'MOBITEL') => void;
}

export function ContactsView({
  contacts,
  onCreate,
  onUpdate,
  onDelete,
  onDialContact,
}: ContactsViewProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [preferredCarrier, setPreferredCarrier] = useState<'AUTO' | 'DIALOG' | 'MOBITEL'>('AUTO');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = contacts.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.phoneNumber.toLowerCase().includes(q);
  });

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setPhoneNumber('');
    setPreferredCarrier('AUTO');
    setNotes('');
    setFormError(null);
    setShowForm(false);
  };

  const startEdit = (c: ContactItem) => {
    setEditingId(c.id);
    setName(c.name);
    setPhoneNumber(c.phoneNumber);
    setPreferredCarrier(c.preferredCarrier);
    setNotes(c.notes ?? '');
    setFormError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      if (editingId) {
        await onUpdate(editingId, { name, phoneNumber, preferredCarrier, notes });
      } else {
        await onCreate({ name, phoneNumber, preferredCarrier, notes });
      }
      resetForm();
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Unable to save contact.';
      if (msg.startsWith('{')) {
        try {
          const parsed = JSON.parse(msg) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          // keep original message
        }
      }
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#F5F7FA]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contacts by name or phone number..."
            className="w-full rounded-xl bg-[#101827] border border-white/10 pl-10 pr-4 py-2.5 text-sm text-[#F5F7FA] placeholder:text-[#F5F7FA]/40 focus:outline-none focus:border-[#00D5C0]"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#00D5C0] text-[#080D18] text-sm font-semibold hover:bg-[#00D5C0]/90 transition-colors whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          Add Contact
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="ncp-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold font-display text-[#F5F7FA]">
              {editingId ? 'Edit Contact' : 'New Contact'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="p-1.5 rounded-lg text-[#F5F7FA]/60 hover:text-[#F5F7FA] hover:bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="rounded-lg border border-[#FF4757]/40 bg-[#FF4757]/10 px-3.5 py-2 text-xs text-[#FF4757]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nimal Perera"
                className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">Phone Number</label>
              <input
                type="tel"
                required
                maxLength={20}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+94771234567"
                className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2 text-sm font-mono-tabular text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">Preferred SIM</label>
              <select
                value={preferredCarrier}
                onChange={(e) =>
                  setPreferredCarrier(e.target.value as 'AUTO' | 'DIALOG' | 'MOBITEL')
                }
                className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
              >
                <option value="AUTO" className="bg-[#080D18] text-[#F5F7FA]">
                  Use Active Selection
                </option>
                <option value="DIALOG" className="bg-[#080D18] text-[#F5F7FA]">
                  Dialog
                </option>
                <option value="MOBITEL" className="bg-[#080D18] text-[#F5F7FA]">
                  Mobitel
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">Notes (optional)</label>
            <input
              type="text"
              maxLength={240}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Office line, mobile, etc."
              className="w-full rounded-lg bg-[#080D18] border border-white/10 px-3.5 py-2 text-sm text-[#F5F7FA] focus:outline-none focus:border-[#00D5C0]"
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-white/10 text-xs font-medium text-[#F5F7FA]/75 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00D5C0] text-[#080D18] text-xs font-semibold hover:bg-[#00D5C0]/90 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Contact'}
            </button>
          </div>
        </form>
      )}

      <div className="ncp-surface rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[#F5F7FA]/85">
              {contacts.length === 0 ? 'No Contacts Saved Yet' : 'No Matching Contacts'}
            </p>
            <p className="text-xs text-[#F5F7FA]/55">
              {contacts.length === 0
                ? 'Save frequently called Dialog, Mobitel, or landline numbers for one-click dialing and caller ID matching.'
                : 'Try adjusting your search filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-xs text-[#F5F7FA]/55">
                  <th className="py-3 px-5 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Phone Number</th>
                  <th className="py-3 px-4 font-medium">SIM Preference</th>
                  <th className="py-3 px-4 font-medium">Notes</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-sm">
                {filtered.map((contact) => (
                  <tr key={contact.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-5 font-medium text-[#F5F7FA]">{contact.name}</td>
                    <td className="py-3.5 px-4 font-mono-tabular text-[#F5F7FA]/85">
                      {contact.phoneNumber}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#F5F7FA]/70">
                      {contact.preferredCarrier === 'AUTO' ? 'Active SIM' : contact.preferredCarrier}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#F5F7FA]/55 max-w-xs truncate">
                      {contact.notes || '—'}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onDialContact(contact.phoneNumber, contact.preferredCarrier)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00D5C0]/15 text-[#00D5C0] text-xs font-medium hover:bg-[#00D5C0]/25 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          Call
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(contact)}
                          aria-label={`Edit ${contact.name}`}
                          className="p-1.5 rounded-lg text-[#F5F7FA]/65 hover:text-[#F5F7FA] hover:bg-white/5"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(contact.id)}
                          aria-label={`Delete ${contact.name}`}
                          className="p-1.5 rounded-lg text-[#F5F7FA]/65 hover:text-[#FF4757] hover:bg-[#FF4757]/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
