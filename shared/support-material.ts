export interface SupportMaterial {
  id: string
  title: string
  description: string
}

export const materialMaxBytes = 6 * 1024 * 1024
export const materialDownloadUrl = (id: string) => '/api/commercial/materiales/' + encodeURIComponent(id)
