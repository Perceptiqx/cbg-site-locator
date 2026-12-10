// Proof files stay in the browser. Drafts and exported assessments contain the
// reference and human-readable filename, not copies of potentially large blobs.
async function localFile(mode, operation) {
  const db = await new Promise((resolve,reject) => {
    const request = indexedDB.open('cbg-atlas-site-proofs',1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction('files',mode), req = operation(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error || new Error('Proof file not stored'));
    });
  } finally { db.close(); }
}
export async function saveProof(file) {
  const proofId = crypto.randomUUID();
  await localFile('readwrite', files => files.add(file,proofId));
  return {proofId,proofName:file.name};
}
export const readProof = id => localFile('readonly', files => files.get(id));
