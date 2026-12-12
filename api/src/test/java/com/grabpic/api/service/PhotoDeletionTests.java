package com.grabpic.api.service;

import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PhotoDeletionTests {
    @Test void reportsPartialFailureInSecondStorageBatchAndCanRetry() {
        var client = mock(S3Client.class);
        var success = DeleteObjectsResponse.builder().build();
        var partial = DeleteObjectsResponse.builder().errors(
                S3Error.builder().key("key-1000").code("InternalError").build()).build();
        when(client.deleteObjects(any(DeleteObjectsRequest.class))).thenReturn(success, partial, success, success);
        var storage = new S3StorageService("us-east-1","test","","","","","","");
        ReflectionTestUtils.setField(storage, "s3Client", client);
        var keys = IntStream.range(0,1001).mapToObj(i -> "key-" + i).toList();
        assertThrows(IllegalStateException.class, () -> storage.deleteObjects(keys));
        assertDoesNotThrow(() -> storage.deleteObjects(keys));
        verify(client, times(4)).deleteObjects(any(DeleteObjectsRequest.class));

        when(client.deleteObject(any(DeleteObjectRequest.class))).thenThrow(S3Exception.builder().message("offline").build());
        assertThrows(S3Exception.class, () -> storage.deleteObject(keys.getFirst()));
    }
}
