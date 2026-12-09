import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageSquarePlus, Star } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { Button, Input, Modal, Select, Textarea } from '../ui/primitives.tsx';
import { toast } from 'sonner';

const CATEGORIES = [
  'Usefulness',
  'Accuracy',
  'Data Quality',
  'Feature Request',
  'Bug / Issue',
] as const;

export function PilotFeedbackModal({
  open,
  onClose,
  pageTitle,
}: {
  open: boolean;
  onClose: () => void;
  pageTitle: string;
}) {
  const location = useLocation();
  const queryClient = useQueryClient();

  const [category, setCategory] = useState<string>('Usefulness');
  const [rating, setRating] = useState<number>(4);
  const [wouldUseWeekly, setWouldUseWeekly] = useState<'yes' | 'no' | 'unsure'>('yes');
  const [contextLabel, setContextLabel] = useState<string>('');
  const [comment, setComment] = useState<string>('');

  const pagePath = `${location.pathname}${location.search || ''}`;

  const submitMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/pilot/feedback', {
        method: 'POST',
        body: {
          pagePath,
          pageTitle,
          contextEntityType: 'page',
          contextLabel: contextLabel.trim() || null,
          category,
          rating,
          wouldUseWeekly:
            wouldUseWeekly === 'yes' ? true : wouldUseWeekly === 'no' ? false : null,
          comment,
        },
      }),
    onSuccess: () => {
      toast.success('Pilot feedback recorded — thank you!');
      queryClient.invalidateQueries({ queryKey: ['pilot-feedback'] });
      queryClient.invalidateQueries({ queryKey: ['pilot-status'] });
      setComment('');
      setContextLabel('');
      setRating(4);
      setCategory('Usefulness');
      setWouldUseWeekly('yes');
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Unable to submit feedback'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Submit Studio Pilot Feedback"
      description="Feedback is automatically linked to your active screen and workspace so product improvements track real studio workflows."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="px-3 py-2 rounded-lg bg-[#0B1020] border border-white/[0.08] text-xs flex items-center justify-between gap-2">
          <span className="text-[#94A3B8]">Linked Screen:</span>
          <span className="font-mono text-[#35A7FF] truncate">
            {pageTitle} ({pagePath})
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Feedback Category</label>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">
              Usefulness / Quality Rating (1–5)
            </label>
            <div className="flex items-center gap-1.5 h-[38px]">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`Rate ${star} out of 5`}
                  className={`p-1.5 rounded-md border transition-colors ${
                    star <= rating
                      ? 'bg-[#F5B942]/15 border-[#F5B942]/40 text-[#F5B942]'
                      : 'bg-[#0B1020] border-white/[0.08] text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  <Star className={`w-4 h-4 ${star <= rating ? 'fill-[#F5B942]' : ''}`} />
                </button>
              ))}
              <span className="ml-1 text-xs font-mono text-[#CBD5E1]">{rating}/5</span>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#94A3B8] mb-1">
            Episode / Analysis Reference (optional)
          </label>
          <Input
            placeholder="e.g., Ep 09 Story AI v2, Q4 Uploaded CSV, Ep 04 Recut Experiment"
            value={contextLabel}
            onChange={(e) => setContextLabel(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-xs text-[#94A3B8] mb-1.5">
            Would your writers’ room or analytics team use this screen weekly?
          </label>
          <div className="flex items-center gap-2">
            {[
              { id: 'yes', label: 'Yes, weekly' },
              { id: 'unsure', label: 'Needs refinement' },
              { id: 'no', label: 'Not yet' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWouldUseWeekly(opt.id as 'yes' | 'no' | 'unsure')}
                className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                  wouldUseWeekly === opt.id
                    ? 'bg-[#7C5CFC]/20 border-[#7C5CFC]/50 text-[#F8FAFC]'
                    : 'bg-[#0B1020] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#94A3B8] mb-1">Detailed Notes</label>
          <Textarea
            required
            minLength={5}
            rows={4}
            placeholder="What worked well, what felt inaccurate or missing, or what would make weekly drop-off reviews faster?"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitMutation.isPending || comment.trim().length < 5}>
            <MessageSquarePlus className="w-4 h-4" />
            {submitMutation.isPending ? 'Submitting...' : 'Submit Feedback'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
