import React, { useState, useEffect, useRef } from "react";
import { CloudUpload, Trash2, X, FolderOpen, Image as ImageIcon, CheckCircle, Loader2 } from "lucide-react";
import { useApi } from "../utils/api.js";
import PredictionDisplay from "../components/common/PredictionDisplay";
import FolderUpload from "../components/common/FolderUpload";
import ExportNonBlank from "../components/common/ExportNonBlank";

function UploadData() {
  const [uploadMode, setUploadMode] = useState(0);
  const [files, setFiles] = useState([]);
  const [folderData, setFolderData] = useState(null);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState(null);
  const [predictions, setPredictions] = useState({});
  const [loadingPredictions, setLoadingPredictions] = useState({});
  const { makeRequest } = useApi();
  
  const pollingIntervalsRef = useRef({});
  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      Object.values(pollingIntervalsRef.current).forEach(interval => {
        clearInterval(interval);
      });
    };
  }, []);

  const pollPredictions = async (mediaId) => {
    try {
      const result = await makeRequest(`predictions/${mediaId}`);
      if (result) {
        setPredictions(prev => ({ ...prev, [mediaId]: result }));
        setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
        return true;
      }
      return false;
    } catch (err) {
      if (err.status === 404) return false;
      console.error(`Error polling predictions for ${mediaId}:`, err);
      setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
      return true;
    }
  };

  const startPolling = (mediaId) => {
    let attempts = 0;
    const maxAttempts = 60;
    const pollInterval = 1000;
    
    setLoadingPredictions(prev => ({ ...prev, [mediaId]: true }));
    
    const interval = setInterval(async () => {
      attempts++;
      const found = await pollPredictions(mediaId);
      
      if (found || attempts >= maxAttempts) {
        clearInterval(interval);
        delete pollingIntervalsRef.current[mediaId];
        
        if (attempts >= maxAttempts && !found) {
          console.warn(`Polling timeout for media ${mediaId}`);
          setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
        }
      }
    }, pollInterval);
    
    pollingIntervalsRef.current[mediaId] = interval;
  };

  const handleTabChange = (newValue) => {
    setUploadMode(newValue);
    setFiles([]);
    setFolderData(null);
    setError(null);
  };

  const handleFolderSelect = (data) => {
    setFolderData(data);
    setFiles(data.files);
  };

  const handleFolderClear = () => {
    setFolderData(null);
    setFiles([]);
  };

  const handleFileSelect = (event) => {
    const selectedFiles = Array.from(event.target.files);
    const validFiles = selectedFiles.filter(file => {
      const isImage = file.type.startsWith('image/');
      if (!isImage) console.warn(`Skipping non-image file: ${file.name}`);
      return isImage;
    });
    
    if (validFiles.length !== selectedFiles.length) {
      setError(`${selectedFiles.length - validFiles.length} non-image file(s) skipped`);
      setTimeout(() => setError(null), 3000);
    }
    
    setFiles(validFiles);
  };

  const removeFile = (index) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const uploadFiles = async () => {
    const filesToUpload = uploadMode === 1 && folderData ? folderData.files : files;
    if (filesToUpload.length === 0) return;
    
    setIsUploading(true);
    setError(null);
    setUploadProgress(0);

    try {
      const fileNames = filesToUpload.map(f => 
        uploadMode === 1 ? (f.webkitRelativePath || f.name) : f.name
      );
      
      const presignResp = await makeRequest(`media/presign-batch`, {
        method: "POST",
        body: JSON.stringify({ file_names: fileNames })
      });

      let presigns = Array.isArray(presignResp) ? presignResp : presignResp?.files || [];
      if (presigns.length !== filesToUpload.length) {
        throw new Error(`Mismatch: ${filesToUpload.length} files but ${presigns.length} presigned URLs`);
      }

      const uploads = presigns.map((item, idx) => ({
        file: filesToUpload[idx],
        upload_url: item.upload_url,
        file_url: item.file_url,
        file_type: "image",
        folder_path: uploadMode === 1 ? (filesToUpload[idx].webkitRelativePath || filesToUpload[idx].name) : null
      }));

      let completedUploads = 0;
      await Promise.all(uploads.map(async (u) => {
        const contentType = u.file.type || "image/jpeg";
        const res = await fetch(u.upload_url, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: u.file
        });
        
        if (!res.ok) {
          const errorText = await res.text().catch(() => 'Unknown error');
          throw new Error(`S3 upload failed for ${u.file.name}: ${res.status} ${errorText}`);
        }
        
        completedUploads++;
        setUploadProgress((completedUploads / uploads.length) * 100);
      }));

      const dbResp = await makeRequest("media/batch", {
        method: "POST",
        body: JSON.stringify({
          files: uploads.map(u => ({ 
            file_url: u.file_url, 
            file_type: u.file_type,
            folder_path: u.folder_path
          }))
        })
      });

      const uploadedFilesArray = Array.isArray(dbResp) ? dbResp : dbResp?.files || [];
      if (uploadedFilesArray.length === 0) throw new Error('No files returned from backend');

      setUploadedFiles(prev => [...uploadedFilesArray, ...prev]);
      setFiles([]);
      setFolderData(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      
      uploadedFilesArray.forEach(file => {
        if (file.id) startPolling(file.id);
      });
      
    } catch (err) {
      console.error("Upload error:", err);
      setError(err.message || "Upload failed");
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const removeUploadedFile = (fileId) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
    setPredictions(prev => {
      const newPreds = { ...prev };
      delete newPreds[fileId];
      return newPreds;
    });
    if (pollingIntervalsRef.current[fileId]) {
      clearInterval(pollingIntervalsRef.current[fileId]);
      delete pollingIntervalsRef.current[fileId];
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="text-center mb-8 animate-fade-in">
          <h1 className="text-4xl font-bold text-gray-900 mb-2">Wildlife Image Analysis</h1>
          <p className="text-gray-600">Upload images and let AI detect animals automatically</p>
        </div>

        {/* Tabs */}
        <div className="bg-white rounded-xl shadow-sm p-1 inline-flex gap-1 animate-slide-up">
          <button
            onClick={() => handleTabChange(0)}
            className={`px-6 py-2.5 rounded-lg font-medium transition-all duration-200 ${
              uploadMode === 0
                ? "bg-blue-600 text-white shadow-md"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4" />
              Upload Files
            </div>
          </button>
          <button
            onClick={() => handleTabChange(1)}
            className={`px-6 py-2.5 rounded-lg font-medium transition-all duration-200 ${
              uploadMode === 1
                ? "bg-blue-600 text-white shadow-md"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4" />
              Upload Folder
            </div>
          </button>
        </div>

        {/* Upload Area */}
        <div className="bg-white rounded-xl shadow-sm p-6 animate-slide-up" style={{animationDelay: '0.1s'}}>
          {uploadMode === 0 ? (
            // File Upload Mode
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-all cursor-pointer shadow-md hover:shadow-lg transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none">
                  <CloudUpload className="w-5 h-5" />
                  <span className="font-medium">Select Images</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handleFileSelect}
                    disabled={isUploading}
                    className="hidden"
                  />
                </label>

                {files.length > 0 && (
                  <>
                    <button
                      onClick={uploadFiles}
                      disabled={isUploading}
                      className="flex items-center gap-2 px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-all shadow-md hover:shadow-lg transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                    >
                      {isUploading ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span className="font-medium">Uploading...</span>
                        </>
                      ) : (
                        <>
                          <CloudUpload className="w-5 h-5" />
                          <span className="font-medium">Upload {files.length} {files.length === 1 ? 'File' : 'Files'}</span>
                        </>
                      )}
                    </button>

                    {!isUploading && (
                      <button
                        onClick={() => {
                          setFiles([]);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        className="px-4 py-3 text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 transition-all"
                      >
                        Clear All
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            // Folder Upload Mode
            <div className="space-y-4">
              <FolderUpload
                onFolderSelect={handleFolderSelect}
                onClear={handleFolderClear}
                disabled={isUploading}
              />
              
              {folderData && folderData.files.length > 0 && (
                <button
                  onClick={uploadFiles}
                  disabled={isUploading}
                  className="w-full flex items-center justify-center gap-2 px-6 py-4 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-all shadow-md hover:shadow-lg transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span className="font-medium text-lg">Uploading {Math.round(uploadProgress)}%...</span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="w-5 h-5" />
                      <span className="font-medium text-lg">Upload Folder ({folderData.files.length} images)</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Progress Bar */}
          {isUploading && uploadProgress > 0 && (
            <div className="mt-4 animate-fade-in">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700">Upload Progress</span>
                <span className="text-sm text-gray-600">{Math.round(uploadProgress)}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-green-500 transition-all duration-300 ease-out"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Alert */}
          {error && (
            <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3 animate-shake">
              <div className="flex-shrink-0 w-5 h-5 rounded-full bg-red-100 flex items-center justify-center">
                <X className="w-3 h-3 text-red-600" />
              </div>
              <p className="text-sm text-red-800 flex-1">{error}</p>
              <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Selected Files Preview */}
        {uploadMode === 0 && files.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 animate-slide-up" style={{animationDelay: '0.2s'}}>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">
              Selected Files ({files.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {files.map((file, index) => (
                <div
                  key={index}
                  className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg hover:border-blue-300 hover:bg-blue-50 transition-all group"
                >
                  <ImageIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{file.name}</p>
                    <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB</p>
                  </div>
                  <button
                    onClick={() => removeFile(index)}
                    disabled={isUploading}
                    className="opacity-0 group-hover:opacity-100 p-1 text-gray-400 hover:text-red-600 transition-all disabled:opacity-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Uploaded Files with Predictions */}
        {uploadedFiles.length > 0 && (
          <div className="space-y-4 animate-slide-up" style={{animationDelay: '0.3s'}}>
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-gray-900">
                Uploaded Files & Predictions ({uploadedFiles.length})
              </h2>
              <ExportNonBlank 
                uploadedFiles={uploadedFiles}
                predictions={predictions}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {uploadedFiles.map((file, index) => (
                <div
                  key={file.id}
                  className="bg-white rounded-xl shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden border border-gray-100 animate-scale-in"
                  style={{animationDelay: `${index * 0.05}s`}}
                >
                  <div className="p-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900 truncate">
                        {file.file_url.split('/').pop()}
                      </p>
                      {file.folder_path && (
                        <p className="text-xs text-gray-500 mt-1 flex items-center gap-1">
                          <FolderOpen className="w-3 h-3" />
                          {file.folder_path}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => removeUploadedFile(file.id)}
                      className="ml-2 p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-4 grid md:grid-cols-2 gap-4">
                    <div className="relative">
                      <img
                        src={file.file_url}
                        alt="Uploaded"
                        className="w-full h-64 object-cover rounded-lg border border-gray-200"
                        onError={(e) => {
                          e.target.style.display = 'none';
                          e.target.nextSibling.style.display = 'flex';
                        }}
                      />
                      <div className="hidden w-full h-64 bg-gray-100 rounded-lg items-center justify-center border border-gray-200">
                        <p className="text-sm text-gray-500">Failed to load image</p>
                      </div>
                    </div>

                    <div>
                      <PredictionDisplay
                        prediction={predictions[file.id]}
                        loading={loadingPredictions[file.id]}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {uploadedFiles.length === 0 && !files.length && (
          <div className="bg-white rounded-xl shadow-sm p-12 text-center animate-fade-in">
            <CloudUpload className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-gray-900 mb-2">No images uploaded yet</h3>
            <p className="text-gray-500">Upload images or folders to start analyzing wildlife</p>
          </div>
        )}
      </div>

      <style jsx>{`
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes slide-up {
          from { 
            opacity: 0;
            transform: translateY(20px);
          }
          to { 
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes scale-in {
          from { 
            opacity: 0;
            transform: scale(0.9);
          }
          to { 
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-5px); }
          75% { transform: translateX(5px); }
        }
        .animate-fade-in {
          animation: fade-in 0.5s ease-out;
        }
        .animate-slide-up {
          animation: slide-up 0.6s ease-out;
        }
        .animate-scale-in {
          animation: scale-in 0.4s ease-out;
        }
        .animate-shake {
          animation: shake 0.3s ease-in-out;
        }
      `}</style>
    </div>
  );
}

export default UploadData;