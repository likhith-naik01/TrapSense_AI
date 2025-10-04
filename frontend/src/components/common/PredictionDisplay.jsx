import React from 'react';
import { Box, Typography, CircularProgress, Chip, Divider, Paper } from '@mui/material';
import { CheckCircle, Cancel, Error as ErrorIcon } from '@mui/icons-material';

function PredictionDisplay({ prediction, loading }) {
  // Debug: Log what we receive
  React.useEffect(() => {
    if (prediction) {
      console.log('PredictionDisplay received:', prediction);
    }
  }, [prediction]);

  // Loading state
  if (loading) {
    return (
      <Paper elevation={0} sx={{ p: 2, bgcolor: 'grey.50' }}>
        <Box display="flex" flexDirection="column" alignItems="center" gap={2}>
          <CircularProgress size={40} />
          <Typography variant="body2" color="text.secondary">
            Processing image...
          </Typography>
        </Box>
      </Paper>
    );
  }

  // No prediction yet
  if (!prediction) {
    return (
      <Paper elevation={0} sx={{ p: 2, bgcolor: 'grey.50' }}>
        <Typography variant="body2" color="text.secondary">
          Waiting for predictions...
        </Typography>
      </Paper>
    );
  }

  // Extract data - handle various formats
  const classification = prediction.classification || 'unknown';
  const confidence = prediction.confidence || 0;
  const species = prediction.species || '';
  const predictions = prediction.predictions || [];

  // Parse species if it's a string
  const speciesList = typeof species === 'string' 
    ? species.split(',').filter(Boolean)
    : Array.isArray(species) ? species : [];

  // Parse predictions if it's a string
  const predictionsList = typeof predictions === 'string'
    ? (() => {
        try {
          return JSON.parse(predictions);
        } catch {
          return [];
        }
      })()
    : Array.isArray(predictions) ? predictions : [];

  const isBlank = classification === 'blank';
  const isNonBlank = classification === 'non-blank';
  const isError = classification === 'error';

  return (
    <Paper elevation={0} sx={{ p: 2, bgcolor: 'grey.50' }}>
      {/* Error state */}
      {isError && (
        <Box display="flex" alignItems="center" gap={1} color="error.main">
          <ErrorIcon />
          <Typography variant="subtitle2">
            Processing Error
          </Typography>
        </Box>
      )}

      {/* Classification Result */}
      {!isError && (
        <>
          <Box display="flex" alignItems="center" gap={1} mb={2}>
            {isBlank && <Cancel color="disabled" fontSize="large" />}
            {isNonBlank && <CheckCircle color="success" fontSize="large" />}
            <Box>
              <Typography variant="h6" fontWeight="bold">
                {isBlank ? 'Blank Image' : 'Animal Detected'}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Confidence: {(confidence * 100).toFixed(1)}%
              </Typography>
            </Box>
          </Box>

          {/* Species Detected */}
          {isNonBlank && speciesList.length > 0 && (
            <>
              <Divider sx={{ my: 2 }} />
              <Box>
                <Typography variant="subtitle2" gutterBottom fontWeight="bold">
                  Species Detected:
                </Typography>
                <Box display="flex" flexWrap="wrap" gap={1}>
                  {speciesList.map((sp, idx) => (
                    <Chip 
                      key={idx}
                      label={sp.trim()}
                      color="primary"
                      size="medium"
                    />
                  ))}
                </Box>
              </Box>
            </>
          )}

          {/* Detection Details */}
          {isNonBlank && predictionsList.length > 0 && (
            <>
              <Divider sx={{ my: 2 }} />
              <Box>
                <Typography variant="subtitle2" gutterBottom fontWeight="bold">
                  Detections ({predictionsList.length}):
                </Typography>
                <Box display="flex" flexDirection="column" gap={1.5} mt={1}>
                  {predictionsList.map((det, idx) => (
                    <Paper 
                      key={idx} 
                      elevation={1}
                      sx={{ 
                        p: 1.5,
                        bgcolor: 'white',
                        border: '1px solid',
                        borderColor: 'grey.300'
                      }}
                    >
                      <Box display="flex" justifyContent="space-between" alignItems="center" mb={0.5}>
                        <Typography variant="body1" fontWeight="medium">
                          {det.class_name || 'Unknown'}
                        </Typography>
                        <Chip 
                          label={`${((det.confidence || 0) * 100).toFixed(1)}%`}
                          size="small"
                          color={(det.confidence || 0) > 0.7 ? 'success' : 'default'}
                        />
                      </Box>
                      {det.bbox && (
                        <Typography variant="caption" color="text.secondary">
                          Box: [{(det.bbox || []).map(v => (typeof v === 'number' ? v.toFixed(1) : v)).join(', ')}]
                        </Typography>
                      )}
                    </Paper>
                  ))}
                </Box>
              </Box>
            </>
          )}

          {/* No detections for non-blank */}
          {isNonBlank && predictionsList.length === 0 && (
            <>
              <Divider sx={{ my: 2 }} />
              <Typography variant="body2" color="text.secondary">
                No specific objects detected, but image is not blank.
              </Typography>
            </>
          )}
        </>
      )}

      {/* Debug info (remove in production) */}
      {process.env.NODE_ENV === 'development' && (
        <Box mt={2} p={1} bgcolor="grey.100" borderRadius={1}>
          <Typography variant="caption" component="pre" sx={{ fontSize: '10px', overflow: 'auto' }}>
            {JSON.stringify(prediction, null, 2)}
          </Typography>
        </Box>
      )}
    </Paper>
  );
}

export default PredictionDisplay;