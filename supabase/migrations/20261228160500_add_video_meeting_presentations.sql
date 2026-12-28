-- Allow private, room-wide video presentations in addition to PDFs and images.
-- Existing meeting uploads remain private and are capped at the platform's 50 MiB limit.

alter table public.host_meeting_files
  drop constraint if exists host_meeting_files_mime_type_check,
  drop constraint if exists host_meeting_files_size_bytes_check;

alter table public.host_meeting_files
  add constraint host_meeting_files_mime_type_check
    check (mime_type in (
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime'
    )),
  add constraint host_meeting_files_size_bytes_check
    check (size_bytes between 1 and 52428800);

update storage.buckets
set
  allowed_mime_types = array[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]::text[],
  file_size_limit = 52428800
where id = 'host-meeting-files';
