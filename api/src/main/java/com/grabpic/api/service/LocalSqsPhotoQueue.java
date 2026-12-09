package com.grabpic.api.service;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.sqs.SqsClient;
import software.amazon.awssdk.services.sqs.model.SendMessageBatchRequestEntry;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;

@Service
@ConditionalOnProperty(name = "photo.queue.provider", havingValue = "local-sqs")
public class LocalSqsPhotoQueue implements PhotoQueue {
    private final SqsClient client;
    private final String queueUrl;
    private final ObjectMapper mapper;

    public LocalSqsPhotoQueue(@Value("${SQS_ENDPOINT}") URI endpoint,
                              @Value("${SQS_QUEUE_URL}") String queueUrl,
                              @Value("${aws.s3.region}") String region, ObjectMapper mapper) {
        this.client = SqsClient.builder().endpointOverride(endpoint).region(Region.of(region)).build();
        this.queueUrl = queueUrl;
        this.mapper = mapper;
    }

    public void sendPhotoForProcessing(String photoId, String storageUrl) {
        sendPhotosForProcessingBatch(List.of(new PhotoMessage(photoId, storageUrl)));
    }

    public void sendPhotosForProcessingBatch(List<PhotoMessage> photos) {
        for (int start = 0; start < photos.size(); start += 10) {
            var entries = new ArrayList<SendMessageBatchRequestEntry>();
            for (var photo : photos.subList(start, Math.min(start + 10, photos.size()))) {
                entries.add(SendMessageBatchRequestEntry.builder().id(photo.photoId())
                        .messageBody(mapper.writeValueAsString(photo)).build());
            }
            var result = client.sendMessageBatch(request -> request.queueUrl(queueUrl).entries(entries));
            if (!result.failed().isEmpty() || result.successful().size() != entries.size()) {
                throw new IllegalStateException("Local SQS did not accept all photo jobs");
            }
        }
    }

    @PreDestroy
    public void close() {
        client.close();
    }
}
